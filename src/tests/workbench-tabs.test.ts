import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initWorkbench } from '../js/workbench';
import { getTabActionTargets, reorderTabIds } from '../js/workbench-tab-ops';

vi.mock('lucide', () => ({ createIcons: vi.fn(), icons: {} }));
vi.mock('@phosphor-icons/web/regular', () => ({}));
vi.mock('../js/i18n/language-switcher.js', () => ({
  createLanguageSwitcher: () => document.createElement('div'),
}));

const IDS = ['merge', 'split', 'compress', 'rotate'];

function openTool(id: string) {
  document
    .querySelector<HTMLButtonElement>(
      `.rail-category [data-tool-id="${id}"] .rail-card-main`
    )!
    .click();
}

function domTabIds(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.wb-tab')).map(
    (el) => el.dataset.tabId || ''
  );
}

function tabEl(id: string): HTMLElement {
  return document.querySelector<HTMLElement>(`.wb-tab[data-tab-id="${id}"]`)!;
}

describe('workbench tab pure operations', () => {
  it('computes close current/others/right/all targets safely', () => {
    expect(getTabActionTargets(IDS, 'split', 'current')).toEqual(['split']);
    expect(getTabActionTargets(IDS, 'split', 'others')).toEqual([
      'merge',
      'compress',
      'rotate',
    ]);
    expect(getTabActionTargets(IDS, 'split', 'right')).toEqual([
      'compress',
      'rotate',
    ]);
    expect(getTabActionTargets(IDS, 'split', 'all')).toEqual(IDS);
    expect(getTabActionTargets(IDS, 'missing', 'all')).toEqual([]);
  });

  it('reorders ids with bounds clamping and unknown id no-op', () => {
    expect(reorderTabIds(IDS, 'merge', 2)).toEqual([
      'split',
      'compress',
      'merge',
      'rotate',
    ]);
    expect(reorderTabIds(IDS, 'rotate', -5)).toEqual([
      'rotate',
      'merge',
      'split',
      'compress',
    ]);
    expect(reorderTabIds(IDS, 'merge', 99)).toEqual([
      'split',
      'compress',
      'rotate',
      'merge',
    ]);
    expect(reorderTabIds(IDS, 'missing', 1)).toEqual(IDS);
  });
});

describe('workbench tab interactions', () => {
  const busyByFrame = new Map<Window, boolean>();

  const setBusy = (id: string, busy: boolean) => {
    const iframe = document.querySelector<HTMLIFrameElement>(
      `.wb-panel#wb-panel-${id} iframe, .wb-panel[id="wb-panel-${id}"] iframe`
    );
    const win = iframe?.contentWindow;
    if (win) busyByFrame.set(win, busy);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    busyByFrame.clear();
    vi.stubGlobal('requestAnimationFrame', (cb: (time: number) => void) => {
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
          tools: IDS.map((id) => ({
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
    localStorage.clear();
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  });

  async function openAllFour() {
    for (const id of IDS) {
      openTool(id);
      const frame = document.querySelector<HTMLIFrameElement>(
        `.wb-panel[id="wb-panel-${id}"] iframe`
      );
      if (frame?.contentWindow) {
        busyByFrame.set(frame.contentWindow, true);
        Object.defineProperty(frame.contentWindow, '__tuheBusy', {
          configurable: true,
          get: () => busyByFrame.get(frame.contentWindow!) ?? false,
        });
      }
    }
    IDS.forEach((id) => setBusy(id, false));
    await vi.advanceTimersByTimeAsync(0);
  }

  it('blocks middle-button autoscroll on mousedown and closes on auxclick', async () => {
    openTool('merge');
    const middleDown = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 1,
    });
    tabEl('merge').dispatchEvent(middleDown);
    expect(middleDown.defaultPrevented).toBe(true);
    expect(domTabIds()).toEqual(['merge']);

    const leftDown = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
    });
    tabEl('merge').dispatchEvent(leftDown);
    expect(leftDown.defaultPrevented).toBe(false);

    tabEl('merge').dispatchEvent(
      new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 })
    );
    await vi.advanceTimersByTimeAsync(250);
    expect(domTabIds()).toEqual([]);
  });

  it('keeps rebuilt pinned cards highlighted for the active tool after favorite toggle', () => {
    openTool('merge');
    document
      .querySelector<HTMLButtonElement>(
        '.rail-category [data-tool-id="merge"] .rail-fav-btn'
      )!
      .click();

    const favPinned = document.querySelector<HTMLElement>(
      '#rail-pinned .rail-card[data-tool-id="merge"]'
    );
    expect(favPinned?.classList.contains('rail-card-active')).toBe(true);
    expect(favPinned?.getAttribute('aria-current')).toBe('page');

    favPinned?.querySelector<HTMLButtonElement>('.rail-fav-btn')?.click();
    const recentPinned = document.querySelector<HTMLElement>(
      '#rail-pinned .rail-card[data-tool-id="merge"]'
    );
    expect(recentPinned?.classList.contains('rail-card-active')).toBe(true);
    expect(recentPinned?.getAttribute('aria-current')).toBe('page');
  });

  it('closes a tab with middle-button auxclick', async () => {
    await openAllFour();
    expect(domTabIds()).toHaveLength(4);
    tabEl('split').dispatchEvent(
      new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 })
    );
    await vi.advanceTimersByTimeAsync(250);
    expect(domTabIds()).toEqual(['merge', 'compress', 'rotate']);
  });

  it('closes tabs to the right from the context menu and activates the anchor tab', async () => {
    await openAllFour();
    tabEl('split').dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 60,
        clientY: 80,
      })
    );
    const menu = document.getElementById('wb-tab-context-menu')!;
    expect(menu.hidden).toBe(false);
    expect(tabEl('rotate').querySelector('.wb-tab-menu')).toBeNull();
    menu
      .querySelector<HTMLButtonElement>('[data-menu-action="right"]')!
      .click();
    await vi.advanceTimersByTimeAsync(600);

    expect(domTabIds()).toEqual(['merge', 'split']);
    expect(tabEl('split').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelectorAll('.wb-tab-active')).toHaveLength(1);
    expect(document.querySelectorAll('.wb-panel-active')).toHaveLength(1);
    expect(
      document
        .getElementById('wb-panel-split')
        ?.classList.contains('wb-panel-active')
    ).toBe(true);
  });

  it('disables close-right on the last tab and closes others from overflow menu', async () => {
    await openAllFour();
    document.querySelector<HTMLButtonElement>('.wb-tab-overflow-btn')!.click();
    const menu = document.getElementById('wb-tab-context-menu')!;
    expect(
      menu.querySelector<HTMLButtonElement>('[data-menu-action="right"]')!
        .disabled
    ).toBe(true);
    expect(menu.hidden).toBe(false);
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );
    expect(menu.hidden).toBe(true);

    tabEl('compress').dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 50,
        clientY: 50,
      })
    );
    menu
      .querySelector<HTMLButtonElement>('[data-menu-action="others"]')!
      .click();
    await vi.advanceTimersByTimeAsync(600);
    expect(domTabIds()).toEqual(['compress']);
    expect(tabEl('compress').getAttribute('aria-selected')).toBe('true');
  });

  it('close all routes busy tabs through confirmDialog and keeps cancelled ones consistent', async () => {
    await openAllFour();
    setBusy('split', true);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    document.querySelector<HTMLButtonElement>('.wb-tab-overflow-btn')!.click();
    document
      .querySelector<HTMLButtonElement>('[data-menu-action="all"]')!
      .click();
    await vi.advanceTimersByTimeAsync(800);

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(domTabIds()).toEqual(['split']);
    expect(tabEl('split').classList.contains('wb-tab-active')).toBe(true);
    expect(document.querySelectorAll('.wb-panel-active')).toHaveLength(1);
    expect(
      document
        .getElementById('wb-panel-split')
        ?.classList.contains('wb-panel-active')
    ).toBe(true);
  });

  it('reorders tabs by drag and keeps Map order, DOM order and keyboard navigation in sync', async () => {
    await openAllFour();
    const list = document.getElementById('tab-list')!;
    document.querySelectorAll<HTMLElement>('.wb-tab').forEach((el) => {
      el.getBoundingClientRect = () => {
        const index = Array.from(list.children).indexOf(el);
        return {
          left: index * 100,
          right: index * 100 + 100,
          width: 100,
          top: 0,
          bottom: 36,
          height: 36,
          x: index * 100,
          y: 0,
          toJSON: () => ({}),
        } as DOMRect;
      };
    });

    tabEl('merge').dispatchEvent(
      new Event('dragstart', { bubbles: true, cancelable: true })
    );
    list.dispatchEvent(
      new MouseEvent('drop', {
        bubbles: true,
        cancelable: true,
        clientX: 200,
      })
    );
    expect(domTabIds()).toEqual(['split', 'merge', 'compress', 'rotate']);
    expect(tabEl('rotate').classList.contains('wb-tab-active')).toBe(true);

    tabEl('rotate').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
    );
    expect(tabEl('split').classList.contains('wb-tab-active')).toBe(true);
    expect(tabEl('split').getAttribute('aria-selected')).toBe('true');

    vi.advanceTimersByTime(250);
    tabEl('merge').click();
    expect(tabEl('merge').classList.contains('wb-tab-active')).toBe(true);
    tabEl('merge').querySelector<HTMLButtonElement>('.wb-tab-close')!.click();
    await vi.advanceTimersByTimeAsync(250);
    expect(domTabIds()).toEqual(['split', 'compress', 'rotate']);
  });
});
