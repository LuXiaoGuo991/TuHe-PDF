import { afterEach, expect, it, vi } from 'vitest';

const SAMPLE = '# Default example';

vi.mock('../js/utils/markdown-editor.js', () => ({
  MarkdownEditor: class {
    private textarea: HTMLTextAreaElement;
    constructor(container: HTMLElement) {
      this.textarea = document.createElement('textarea');
      this.textarea.value = '# Default example';
      container.appendChild(this.textarea);
    }
    getContent() {
      return this.textarea.value;
    }
  },
}));

afterEach(() => Reflect.deleteProperty(window, '__tuheBusy'));

it('registers after the shared state and protects edits but not the initial example', async () => {
  document.body.innerHTML = '<div id="markdown-editor-container"></div>';
  // Match the HTML order: tool module, main.ts -> state.ts, DOMContentLoaded.
  await import('../js/logic/markdown-to-pdf-page');
  await import('../js/state');
  document.dispatchEvent(new Event('DOMContentLoaded'));

  const textarea = document.querySelector('textarea')!;
  expect(textarea.value).toBe(SAMPLE);
  expect(Reflect.get(window, '__tuheBusy')).toBe(false);

  textarea.value = '# My document';
  expect(Reflect.get(window, '__tuheBusy')).toBe(true);
  textarea.value = '';
  expect(Reflect.get(window, '__tuheBusy')).toBe(false);
  textarea.value = SAMPLE;
  expect(Reflect.get(window, '__tuheBusy')).toBe(false);
});
