import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { initWorkbench } from '../js/workbench';
import { registerToolTask } from '../js/utils/tool-task-state';

vi.mock('lucide', () => ({ createIcons: vi.fn(), icons: {} }));
vi.mock('@phosphor-icons/web/regular', () => ({}));
vi.mock('../js/i18n/language-switcher.js', () => ({
  createLanguageSwitcher: () => document.createElement('div'),
}));

function openTool(id: string) {
  document.querySelector<HTMLButtonElement>(`[data-tool-id="${id}"]`)!.click();
}

function activeFrame() {
  return document.querySelector<HTMLIFrameElement>('.wb-panel-active iframe')!;
}

function attachTask(frame: HTMLIFrameElement, hasTask: () => boolean) {
  // Same getter installed by registerToolTask inside each tool document.
  Object.defineProperty(frame.contentWindow, '__tuheBusy', {
    configurable: true,
    get: hasTask,
  });
  frame.contentDocument!.body.innerHTML =
    '<input type="file"><div id="loader-modal" class="hidden"></div>';
}

beforeEach(() => {
  vi.useFakeTimers();
  // 同步执行 rAF：让「load + 双 rAF 后就绪」的链路在测试内可控
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
  document.body.innerHTML = `
    <div id="tool-rail"><div id="rail-categories"></div></div>
    <button id="rail-toggle"></button>
    <div id="tab-bar"><div id="tab-list"></div></div>
    <div id="tab-panels"></div><div id="tuhe-home"></div>`;
  initWorkbench({
    categories: [
      {
        name: 'Tools',
        tools: ['merge', 'split', 'compress'].map((id) => ({
          id,
          name: id,
          href: 'about:blank',
          icon: 'ph-file',
        })),
      },
    ],
    categoryTranslationKeys: {},
    toolTranslationKeys: {},
    t: (key) => key,
    isToolDisabled: () => false,
  });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  Reflect.deleteProperty(window, '__tuheBusy');
});

describe('workbench live task state', () => {
  it('reads current files even when the file input has been cleared', () => {
    let files: File[] = [];
    registerToolTask(() => files.length > 0);
    const hasTask = () => Reflect.get(window, '__tuheBusy');
    expect(hasTask()).toBe(false);
    files.push(new File(['pdf'], 'document.pdf'));
    expect(hasTask()).toBe(true);
    files = [];
    expect(hasTask()).toBe(false);
  });

  it('preserves a dropped-file task when opening another tool', () => {
    openTool('merge');
    const frame = activeFrame();
    const files = [new File(['pdf'], 'document.pdf')];
    attachTask(frame, () => files.length > 0);
    expect(frame.contentDocument!.querySelector('input')!.files!.length).toBe(
      0
    );
    openTool('split');
    expect(frame.isConnected).toBe(true);
    expect(document.querySelectorAll('.wb-tab')).toHaveLength(2);
    openTool('merge');
    expect(activeFrame()).toBe(frame);
  });

  it('asks before closing a loaded task and preserves it on cancel', async () => {
    openTool('merge');
    const frame = activeFrame();
    attachTask(frame, () => true);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    document.querySelector<HTMLButtonElement>('.wb-tab-close')!.click();
    await Promise.resolve();
    expect(confirm).toHaveBeenCalledOnce();
    expect(frame.isConnected).toBe(true);
    expect(document.querySelectorAll('.wb-tab')).toHaveLength(1);
  });

  it('reuses the tab after its actual task is cleared, despite a stale input', () => {
    openTool('merge');
    const frame = activeFrame();
    let hasTask = true;
    attachTask(frame, () => hasTask);
    Object.defineProperty(
      frame.contentDocument!.querySelector('input'),
      'files',
      {
        value: [new File(['pdf'], 'old.pdf')],
      }
    );
    hasTask = false;
    openTool('split');
    expect(document.querySelectorAll('.wb-tab')).toHaveLength(1);
    // 原位替换：旧面板保留到新面板就绪，再交叉淡出移除
    expect(frame.isConnected).toBe(true);
    expect(
      frame.closest('.wb-panel')!.classList.contains('wb-panel-superseded')
    ).toBe(true);
    activeFrame().dispatchEvent(new Event('load'));
    vi.advanceTimersByTime(600);
    expect(frame.isConnected).toBe(false);
  });

  it('preserves processing work even if it has no retained input files', () => {
    openTool('merge');
    const frame = activeFrame();
    attachTask(frame, () => false);
    frame
      .contentDocument!.getElementById('loader-modal')!
      .classList.remove('hidden');
    openTool('split');
    expect(frame.isConnected).toBe(true);
    expect(document.querySelectorAll('.wb-tab')).toHaveLength(2);
  });
});

describe('workbench open transition', () => {
  it('shows the loading hint only after 400ms and keeps it at least 300ms', () => {
    openTool('merge');
    const panel = document.querySelector('.wb-panel-active')!;
    const hint = panel.querySelector('.wb-panel-loading')!;
    expect(hint.classList.contains('visible')).toBe(false);
    vi.advanceTimersByTime(400);
    expect(hint.classList.contains('visible')).toBe(true);
    activeFrame().dispatchEvent(new Event('load'));
    // 刚出现就加载完成：小签仍停留满最小时长，不闪现
    expect(hint.classList.contains('visible')).toBe(true);
    vi.advanceTimersByTime(300);
    expect(hint.classList.contains('visible')).toBe(false);
    vi.advanceTimersByTime(250);
    expect(panel.querySelector('.wb-panel-loading')).toBeNull();
  });

  it('never shows the hint when loading finishes within 400ms', () => {
    openTool('merge');
    const panel = document.querySelector('.wb-panel-active')!;
    vi.advanceTimersByTime(350);
    activeFrame().dispatchEvent(new Event('load'));
    vi.advanceTimersByTime(600);
    expect(panel.querySelector('.wb-panel-loading')).toBeNull();
  });

  it('holds the minimum transition duration before the entrance', () => {
    openTool('merge');
    const panel = document.querySelector('.wb-panel-active')!;
    activeFrame().dispatchEvent(new Event('load'));
    // 加载极快：也要等满最小过渡时长（首页退场完成）再入场
    vi.advanceTimersByTime(200);
    expect(panel.classList.contains('wb-frame-ready')).toBe(false);
    vi.advanceTimersByTime(100);
    expect(panel.classList.contains('wb-frame-ready')).toBe(true);
  });

  it('skips the minimum wait under prefers-reduced-motion', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: query.includes('prefers-reduced-motion'),
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList
    );
    openTool('merge');
    const panel = document.querySelector('.wb-panel-active')!;
    activeFrame().dispatchEvent(new Event('load'));
    vi.advanceTimersByTime(0);
    expect(panel.classList.contains('wb-frame-ready')).toBe(true);
  });

  it('keeps the background running until the active panel settles', () => {
    const events: boolean[] = [];
    const onSettled = (e: Event) =>
      events.push((e as CustomEvent<{ settled: boolean }>).detail.settled);
    window.addEventListener('tuhe:tool-settled', onSettled);
    try {
      openTool('merge');
      expect(events).toEqual([false]);
      activeFrame().dispatchEvent(new Event('load'));
      vi.advanceTimersByTime(600);
      expect(events).toEqual([false, true]);
    } finally {
      window.removeEventListener('tuhe:tool-settled', onSettled);
    }
  });
});
