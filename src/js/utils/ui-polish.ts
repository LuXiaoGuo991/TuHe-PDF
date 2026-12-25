import { t } from '../i18n/i18n';

const EXIT_ANIMATED_IDS = new Set([
  'loader-modal',
  'alert-modal',
  'preview-modal',
  'warning-modal',
  'shortcuts-modal',
  'clear-confirm-modal',
]);

const KNOWN_OVERLAY_SELECTOR = [
  '#loader-modal',
  '#alert-modal',
  '#preview-modal',
  '#warning-modal',
  '#shortcuts-modal',
  '#clear-confirm-modal',
  '#password-modal',
  '#password-batch-modal',
  '#pdf-password-modal',
  '.modal-overlay',
  '#mdSettingsModal',
].join(', ');

const MODAL_FOCUS_SELECTOR: Record<string, string[]> = {
  'alert-modal': ['#alert-ok'],
  'clear-confirm-modal': ['#clear-cancel-btn', '#clear-confirm-btn'],
  'warning-modal': ['#warning-cancel-btn', '#warning-confirm-btn'],
  'preview-modal': ['#preview-close-btn'],
  'shortcuts-modal': ['#shortcut-search', '#close-shortcuts-modal'],
  'password-modal': ['#password-modal-input'],
  'password-batch-modal': ['#batch-modal-shared-input'],
  mdSettingsModal: ['#mdCloseSettings'],
};

const FOCUSABLE_SELECTOR =
  'button:not(:disabled), [href], input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

const translateOr = (key: string, fallback: string): string => {
  const value = t(key);
  return value && value !== key ? value : fallback;
};

export const initUiPolish = (): void => {
  if (document.documentElement.dataset.uiPolish === 'ready') return;
  document.documentElement.dataset.uiPolish = 'ready';

  const reduceMotion = () =>
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  /* ---------- 弹窗：进出场、Esc、遮罩点击、焦点管理 ---------- */

  const openStates = new WeakMap<HTMLElement, boolean>();
  const focusOrigins = new WeakMap<HTMLElement, HTMLElement | null>();
  const exitTimers = new WeakMap<HTMLElement, number>();
  let lastExternalFocus: HTMLElement | null =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

  document.addEventListener(
    'focusin',
    (event) => {
      if (
        event.target instanceof HTMLElement &&
        !event.target.closest(KNOWN_OVERLAY_SELECTOR)
      ) {
        lastExternalFocus = event.target;
      }
    },
    true
  );

  const isModalOpen = (modal: HTMLElement): boolean => {
    if (modal.id === 'mdSettingsModal') {
      return modal.style.display !== 'none';
    }
    return (
      !modal.classList.contains('hidden') &&
      modal.style.display !== 'none' &&
      modal.getAttribute('aria-hidden') !== 'true'
    );
  };

  const zIndexOf = (el: HTMLElement): number => {
    const value = Number.parseInt(getComputedStyle(el).zIndex, 10);
    return Number.isFinite(value) ? value : 0;
  };

  const getOpenModals = (): HTMLElement[] =>
    Array.from(document.querySelectorAll<HTMLElement>(KNOWN_OVERLAY_SELECTOR))
      .filter(isModalOpen)
      .sort((a, b) => zIndexOf(a) - zIndexOf(b));

  const isVisibleControl = (el: HTMLElement): boolean => {
    if (el.style.display === 'none' || el.classList.contains('hidden'))
      return false;
    if (
      typeof el.getClientRects === 'function' &&
      el.getClientRects().length === 0
    ) {
      return false;
    }
    return true;
  };

  const focusModal = (modal: HTMLElement) => {
    if (!isModalOpen(modal) || !modal.isConnected) return;
    const selectors = MODAL_FOCUS_SELECTOR[modal.id] || [];
    for (const selector of selectors) {
      const candidate = modal.querySelector<HTMLElement>(selector);
      if (
        candidate &&
        !candidate.hasAttribute('disabled') &&
        isVisibleControl(candidate)
      ) {
        candidate.focus({ preventScroll: true });
        return;
      }
    }
    const firstControl = Array.from(
      modal.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
    ).find(isVisibleControl);
    (firstControl || modal).focus({ preventScroll: true });
  };

  const ensureDialogSemantics = (modal: HTMLElement) => {
    if (!modal.hasAttribute('role')) {
      modal.setAttribute(
        'role',
        modal.id === 'loader-modal' ? 'status' : 'dialog'
      );
    }
    if (modal.getAttribute('role') === 'dialog') {
      modal.setAttribute('aria-modal', 'true');
    }
    if (!modal.hasAttribute('tabindex')) modal.setAttribute('tabindex', '-1');

    const labelledBy: Record<string, string> = {
      'alert-modal': 'alert-title',
      'warning-modal': 'warning-title',
      'shortcuts-modal': 'shortcuts-modal-title',
      'clear-confirm-modal': 'clear-confirm-title',
      'loader-modal': 'loader-text',
    };
    const labelId = labelledBy[modal.id];
    if (
      labelId &&
      document.getElementById(labelId) &&
      !modal.hasAttribute('aria-labelledby')
    ) {
      modal.setAttribute('aria-labelledby', labelId);
    }
  };

  const handleModalState = (modal: HTMLElement) => {
    ensureDialogSemantics(modal);
    const nextOpen = isModalOpen(modal);
    modal.classList.toggle('ui-modal-live', nextOpen);
    const prevOpen = openStates.get(modal);
    openStates.set(modal, nextOpen);
    if (prevOpen === nextOpen) return;

    const existingTimer = exitTimers.get(modal);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      exitTimers.delete(modal);
    }

    if (nextOpen) {
      modal.classList.remove('ui-modal-leaving');
      const active = document.activeElement;
      const origin =
        active instanceof HTMLElement &&
        !modal.contains(active) &&
        !active.closest(KNOWN_OVERLAY_SELECTOR)
          ? active
          : lastExternalFocus;
      focusOrigins.set(modal, origin);
      window.setTimeout(() => focusModal(modal), 24);
      return;
    }

    if (
      EXIT_ANIMATED_IDS.has(modal.id) &&
      modal.classList.contains('hidden') &&
      !reduceMotion()
    ) {
      modal.classList.add('ui-modal-leaving');
      const timer = window.setTimeout(() => {
        modal.classList.remove('ui-modal-leaving');
        exitTimers.delete(modal);
      }, 170);
      exitTimers.set(modal, timer);
    }

    const otherOpen = getOpenModals();
    if (otherOpen.length > 0) {
      focusModal(otherOpen[otherOpen.length - 1]);
    } else {
      const origin = focusOrigins.get(modal);
      focusOrigins.delete(modal);
      if (origin?.isConnected) {
        try {
          origin.focus({ preventScroll: true });
        } catch {
          /* 元素不可聚焦时忽略 */
        }
      }
    }
  };

  const scanModals = () => {
    document
      .querySelectorAll<HTMLElement>(KNOWN_OVERLAY_SELECTOR)
      .forEach(handleModalState);
  };

  scanModals();
  new MutationObserver((records) => {
    const dirty = new Set<HTMLElement>();
    for (const record of records) {
      if (record.type === 'attributes') {
        const target = record.target;
        if (
          target instanceof HTMLElement &&
          target.matches(KNOWN_OVERLAY_SELECTOR)
        ) {
          dirty.add(target);
        } else if (target instanceof HTMLElement) {
          target
            .querySelectorAll<HTMLElement>(KNOWN_OVERLAY_SELECTOR)
            .forEach((m) => dirty.add(m));
        }
      } else {
        record.addedNodes.forEach((node) => {
          if (!(node instanceof HTMLElement)) return;
          if (node.matches(KNOWN_OVERLAY_SELECTOR)) dirty.add(node);
          node
            .querySelectorAll<HTMLElement>(KNOWN_OVERLAY_SELECTOR)
            .forEach((m) => dirty.add(m));
        });
      }
    }
    dirty.forEach(handleModalState);
  }).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'aria-hidden'],
  });

  const requestModalClose = (modal: HTMLElement): boolean => {
    if (modal.id === 'loader-modal' || !isModalOpen(modal)) return false;

    let trigger: HTMLElement | null = null;
    if (modal.id === 'alert-modal') {
      trigger = modal.querySelector('#alert-ok');
    } else if (modal.id === 'clear-confirm-modal') {
      trigger = modal.querySelector('#clear-cancel-btn');
    } else if (modal.id === 'warning-modal') {
      const cancel = modal.querySelector<HTMLElement>('#warning-cancel-btn');
      trigger =
        cancel && cancel.style.display !== 'none'
          ? cancel
          : modal.querySelector('#warning-confirm-btn');
    } else if (modal.id === 'preview-modal') {
      trigger = modal.querySelector('#preview-close-btn');
    } else if (modal.id === 'shortcuts-modal') {
      trigger = modal.querySelector('#close-shortcuts-modal');
    } else if (modal.id === 'mdSettingsModal') {
      trigger = modal.querySelector('#mdCloseSettings');
    } else if (modal.id === 'password-modal') {
      trigger = modal.querySelector('#password-modal-cancel');
    } else if (modal.id === 'password-batch-modal') {
      trigger = modal.querySelector('#batch-modal-cancel');
    } else if (modal.classList.contains('modal-overlay')) {
      trigger =
        modal.querySelector('#modal-cancel') ||
        modal.querySelector('#modal-ok');
    }

    if (trigger instanceof HTMLElement && trigger.click) {
      trigger.click();
      return true;
    }
    return false;
  };

  document.addEventListener(
    'keydown',
    (event) => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('.language-switcher')) return;

      const openModals = getOpenModals();
      if (openModals.length === 0) return;
      const topModal = openModals[openModals.length - 1];

      if (event.key === 'Escape') {
        if (requestModalClose(topModal)) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }

      if (event.key !== 'Tab') return;
      const focusables = Array.from(
        topModal.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter(isVisibleControl);
      const active = document.activeElement as HTMLElement | null;
      if (focusables.length === 0) {
        event.preventDefault();
        topModal.focus({ preventScroll: true });
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && (active === first || !topModal.contains(active))) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (
        !event.shiftKey &&
        (active === last || !topModal.contains(active))
      ) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    },
    true
  );

  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    if (!target || !(target instanceof HTMLElement)) return;
    const modal = target.closest<HTMLElement>(KNOWN_OVERLAY_SELECTOR);
    if (!modal || event.target !== modal || !isModalOpen(modal)) return;
    if (
      [
        'warning-modal',
        'preview-modal',
        'shortcuts-modal',
        'clear-confirm-modal',
      ].includes(modal.id)
    ) {
      requestModalClose(modal);
    }
  });

  /* ---------- 全站文件拖放反馈 ---------- */

  const isFileDrag = (event: DragEvent): boolean =>
    Array.from(event.dataTransfer?.types || []).includes('Files');

  const dragDepth = new Map<HTMLElement, number>();
  let activeDropZone: HTMLElement | null = null;

  const clearDragState = () => {
    dragDepth.clear();
    activeDropZone = null;
    document.body.classList.remove('ui-file-drag-active');
    document
      .querySelectorAll<HTMLElement>('.ui-drop-zone.is-dragging')
      .forEach((zone) => {
        zone.classList.remove('is-dragging');
        zone.removeAttribute('data-drop-label');
      });
  };

  const setActiveDropZone = (zone: HTMLElement | null) => {
    if (activeDropZone && activeDropZone !== zone) {
      dragDepth.delete(activeDropZone);
      activeDropZone.classList.remove('is-dragging');
      activeDropZone.removeAttribute('data-drop-label');
    }
    activeDropZone = zone;
    document.body.classList.toggle('ui-file-drag-active', Boolean(zone));
    if (zone) {
      zone.classList.add('is-dragging');
      zone.dataset.dropLabel = translateOr(
        'upload.releaseToDrop',
        'Release to add files'
      );
    }
  };

  window.addEventListener('dragenter', (event) => {
    if (!isFileDrag(event)) return;
    const target = event.target as HTMLElement | null;
    const zone = target?.closest?.<HTMLElement>('.ui-drop-zone');
    if (!zone) return;
    dragDepth.set(zone, (dragDepth.get(zone) || 0) + 1);
    setActiveDropZone(zone);
  });

  window.addEventListener('dragover', (event) => {
    if (!isFileDrag(event)) return;
    const target = event.target as HTMLElement | null;
    const zone = target?.closest?.<HTMLElement>('.ui-drop-zone');
    if (zone) {
      event.preventDefault();
      setActiveDropZone(zone);
    } else if (activeDropZone) {
      setActiveDropZone(null);
      document.body.classList.add('ui-file-drag-active');
    }
  });

  window.addEventListener('dragleave', (event) => {
    if (!activeDropZone) return;
    const target = event.target as HTMLElement | null;
    const zone = target?.closest?.<HTMLElement>('.ui-drop-zone');
    const related = event.relatedTarget as Node | null;
    if (!zone) {
      if (!related || !document.contains(related)) clearDragState();
      return;
    }
    const nextDepth = Math.max(0, (dragDepth.get(zone) || 1) - 1);
    if ((related && !zone.contains(related)) || (nextDepth === 0 && !related)) {
      dragDepth.set(zone, 0);
      setActiveDropZone(null);
      document.body.classList.add('ui-file-drag-active');
    } else {
      dragDepth.set(zone, nextDepth);
      setActiveDropZone(zone);
    }
  });

  window.addEventListener('drop', (event) => {
    if (activeDropZone || isFileDrag(event)) {
      event.preventDefault();
    }
    clearDragState();
  });
  window.addEventListener('dragend', clearDragState);
  window.addEventListener('blur', clearDragState);

  /* ---------- FAQ <details> 收束动画 ---------- */

  const isFaqDetails = (details: HTMLDetailsElement): boolean =>
    Boolean(
      details.querySelector(
        'summary :is([data-lucide="chevron-down"], .lucide-chevron-down, .ph-chevron-down)'
      )
    );

  document
    .querySelectorAll<HTMLDetailsElement>('details')
    .forEach((details) => {
      if (isFaqDetails(details)) details.classList.add('ui-faq-details');
    });

  document.addEventListener('click', (event) => {
    const summary = (event.target as HTMLElement | null)?.closest('summary');
    if (!summary) return;
    const details = summary.parentElement as HTMLDetailsElement | null;
    if (
      !details ||
      details.tagName !== 'DETAILS' ||
      !details.classList.contains('ui-faq-details')
    )
      return;
    if (event.target instanceof Element && event.target.closest('a, button'))
      return;

    if (
      !details.open ||
      reduceMotion() ||
      typeof details.animate !== 'function'
    )
      return;
    if (details.dataset.uiClosing === 'true') {
      event.preventDefault();
      return;
    }

    event.preventDefault();
    details.dataset.uiClosing = 'true';
    const content = Array.from(details.children).filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement && child.tagName !== 'SUMMARY'
    );
    if (content.length === 0) {
      details.open = false;
      delete details.dataset.uiClosing;
      return;
    }
    const animations = content.map((el) =>
      el.animate(
        [
          { opacity: 1, transform: 'translateY(0)' },
          { opacity: 0, transform: 'translateY(-4px)' },
        ],
        { duration: 130, easing: 'ease-in', fill: 'both' }
      )
    );
    Promise.all(
      animations.map((animation) =>
        animation.finished.catch((): void => undefined)
      )
    ).then(() => {
      animations.forEach((animation) => animation.cancel());
      if (details.dataset.uiClosing === 'true') details.open = false;
      delete details.dataset.uiClosing;
    });
  });

  /* ---------- 文件列表行内图标按钮无障碍标签 ---------- */

  const labelFileListIconButtons = () => {
    const label = translateOr('upload.removeFile', 'Remove file');
    document
      .querySelectorAll<HTMLElement>('#file-display-area, #file-list')
      .forEach((container) => {
        container
          .querySelectorAll<HTMLButtonElement>('button')
          .forEach((button) => {
            if (
              button.textContent?.trim() ||
              button.getAttribute('aria-label')
            ) {
              return;
            }
            button.setAttribute('aria-label', label);
            if (!button.title) button.title = label;
          });
      });
  };
  labelFileListIconButtons();
  if (typeof MutationObserver !== 'undefined') {
    const listObserver = new MutationObserver(() => labelFileListIconButtons());
    document
      .querySelectorAll<HTMLElement>('#file-display-area, #file-list')
      .forEach((container) =>
        listObserver.observe(container, { childList: true, subtree: true })
      );
  }

  /* ---------- Markdown 编辑器纸张模式与站点主题协调 ---------- */

  const editor = document.querySelector<HTMLElement>('.md-editor');
  const editorPaperButton = document.getElementById('mdPaperThemeToggle');
  const editorThemeSlider = document.getElementById('themeToggle');
  if (editor && editorPaperButton && editorThemeSlider) {
    let manualEditorTheme = false;
    editorPaperButton.addEventListener('click', () => {
      manualEditorTheme = true;
      window.setTimeout(() => {
        const light = editor.classList.contains('light-mode');
        editorPaperButton.setAttribute('aria-pressed', String(light));
      }, 0);
    });
    const syncEditorTheme = (theme: string | null) => {
      if (manualEditorTheme) return;
      const light = theme === 'light';
      editor.classList.toggle('light-mode', light);
      editorThemeSlider.classList.toggle('active', light);
      editorPaperButton.setAttribute('aria-pressed', String(light));
      const label = translateOr(
        'markdownEditor.togglePaperTheme',
        'Toggle preview light / dark'
      );
      editorPaperButton.setAttribute('aria-label', label);
      editorPaperButton.title = label;
    };
    syncEditorTheme(document.documentElement.getAttribute('data-theme'));
    window.addEventListener('tuhe:theme-change', (event) => {
      syncEditorTheme(
        (event as CustomEvent<{ theme?: string }>).detail?.theme || null
      );
    });
  }
};
