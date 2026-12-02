/**
 * TuHe PDF 工作台（第一阶段：结构）
 *
 * 左侧卡片栏（收起/展开、分类、搜索、滚动）+ 右侧多标签工作区（iframe）。
 * - 点击卡片在右侧打开工具；当前标签页无任务时直接替换，有任务时才新增标签页
 * - 标签页可单独关闭；全部关闭后显示 TuHe 默认首页
 * - 关闭前检测 iframe 内是否有未完成任务（文件已上传 / 处理中），有则弹确认
 */
import { createIcons, icons } from 'lucide';
import '@phosphor-icons/web/regular';
import { createLanguageSwitcher } from './i18n/language-switcher.js';

interface WorkbenchTool {
  id: string;
  href: string;
  name: string;
  icon: string;
  subtitle?: string;
}

interface WorkbenchCategory {
  name: string;
  tools: WorkbenchTool[];
}

interface WorkbenchDeps {
  categories: WorkbenchCategory[];
  categoryTranslationKeys: Record<string, string>;
  toolTranslationKeys: Record<string, string>;
  t: (key: string, options?: Record<string, unknown>) => string;
  isToolDisabled: (id: string) => boolean;
}

interface TabEntry {
  id: string;
  title: string;
  icon: string;
  tabEl: HTMLElement;
  panelEl: HTMLElement;
  iframe: HTMLIFrameElement;
  /** iframe 已完成加载且首帧就绪（入场淡入已启动） */
  frameReady: boolean;
  /** 原位替换时被保留的旧面板；新面板就绪或本标签关闭时移除 */
  supersedes?: HTMLElement | null;
}

const RAIL_EXPANDED_KEY = 'tuhe.rail.expanded';
const BASE_TITLE_FALLBACK = 'TuHe PDF - 图合 · 浏览器端 PDF 工作台';

/** 最小过渡时长：加载再快也等首页退场（0.18s）完成后再让内容浮现，避免一闪而过 */
const MIN_TRANSITION_MS = 250;
/** 加载小签延迟：避开最小过渡窗口 + 余量，快加载全程无提示、小签不会闪现 */
const LOADING_HINT_DELAY_MS = 400;
/** 小签一旦出现至少停留这么久，避免刚出现就消失的闪烁 */
const LOADING_HINT_MIN_VISIBLE_MS = 300;

export const initWorkbench = (deps: WorkbenchDeps): void => {
  const rail = document.getElementById('tool-rail');
  const railCategories = document.getElementById('rail-categories');
  const railScroll = document.getElementById('rail-scroll');
  const railToggle = document.getElementById('rail-toggle');
  const searchInput = document.getElementById(
    'rail-search-input'
  ) as HTMLInputElement | null;
  const tabBar = document.getElementById('tab-bar');
  const tabList = document.getElementById('tab-list');
  const panelsHost = document.getElementById('tab-panels');
  const home = document.getElementById('tuhe-home');
  const backdrop = document.getElementById('rail-backdrop');
  const mobileRailBtn = document.getElementById('mobile-rail-btn');
  const topbarRailBtn = document.getElementById('topbar-rail-btn');

  if (
    !rail ||
    !railCategories ||
    !railToggle ||
    !tabBar ||
    !tabList ||
    !panelsHost ||
    !home
  ) {
    return;
  }

  const { categories, categoryTranslationKeys, toolTranslationKeys, t } = deps;

  const tabs = new Map<string, TabEntry>();
  let activeTabId: string | null = null;

  const toolIndex = new Map<string, WorkbenchTool>();
  categories.forEach((category) => {
    category.tools.forEach((tool) => {
      if (tool.href) toolIndex.set(tool.id, tool);
    });
  });

  const translateToolName = (tool: WorkbenchTool): string => {
    const key = toolTranslationKeys[tool.name];
    return key ? t(`${key}.name`) : tool.name;
  };

  const translateToolSubtitle = (tool: WorkbenchTool): string => {
    const key = toolTranslationKeys[tool.name];
    return key ? t(`${key}.subtitle`) : tool.subtitle || '';
  };

  const refreshIcons = () => createIcons({ icons });

  /* ---------- 卡片栏渲染 ---------- */

  const createToolCard = (tool: WorkbenchTool): HTMLButtonElement => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'rail-card';
    card.dataset.toolId = tool.id;

    const name = translateToolName(tool);
    const subtitle = translateToolSubtitle(tool);
    card.title = subtitle ? `${name} — ${subtitle}` : name;

    const iconWrap = document.createElement('span');
    iconWrap.className = 'rail-card-icon';
    if (tool.icon.startsWith('ph-')) {
      const icon = document.createElement('i');
      icon.className = `ph ${tool.icon}`;
      iconWrap.appendChild(icon);
    } else {
      const icon = document.createElement('i');
      icon.setAttribute('data-lucide', tool.icon);
      iconWrap.appendChild(icon);
    }

    const text = document.createElement('span');
    text.className = 'rail-card-text';
    const nameEl = document.createElement('span');
    nameEl.className = 'rail-card-name';
    nameEl.textContent = name;
    text.appendChild(nameEl);
    if (subtitle) {
      const subtitleEl = document.createElement('span');
      subtitleEl.className = 'rail-card-subtitle';
      subtitleEl.textContent = subtitle;
      text.appendChild(subtitleEl);
    }

    card.append(iconWrap, text);
    card.addEventListener('click', () => openTab(tool.id));
    return card;
  };

  const renderRail = () => {
    railCategories.textContent = '';

    categories.forEach((category) => {
      const tools = category.tools.filter(
        (tool) => tool.href && !deps.isToolDisabled(tool.id)
      );
      if (tools.length === 0) return;

      const group = document.createElement('div');
      group.className = 'rail-category';
      group.dataset.category = category.name;

      const header = document.createElement('button');
      header.type = 'button';
      header.className = 'rail-category-header';

      const title = document.createElement('span');
      title.className = 'rail-category-title';
      const categoryKey = categoryTranslationKeys[category.name];
      title.textContent = categoryKey ? t(categoryKey) : category.name;

      const chevron = document.createElement('i');
      chevron.setAttribute('data-lucide', 'chevron-down');
      chevron.className = 'rail-chevron w-4 h-4';

      header.append(title, chevron);

      const toolsWrap = document.createElement('div');
      toolsWrap.className = 'rail-category-tools';
      tools.forEach((tool) => toolsWrap.appendChild(createToolCard(tool)));

      header.addEventListener('click', () => {
        const collapsed = group.classList.toggle('collapsed');
        toolsWrap.style.maxHeight = collapsed
          ? '0px'
          : `${toolsWrap.scrollHeight}px`;
        if (!collapsed) {
          window.setTimeout(() => {
            if (!group.classList.contains('collapsed')) {
              toolsWrap.style.maxHeight = 'none';
            }
          }, 320);
        }
      });

      group.append(header, toolsWrap);
      railCategories.appendChild(group);
    });

    refreshIcons();
  };

  /* ---------- 搜索过滤 ---------- */

  const filterRail = (term: string) => {
    const query = term.toLowerCase().trim();
    let anyVisible = false;

    railCategories
      .querySelectorAll<HTMLElement>('.rail-category')
      .forEach((group) => {
        let groupVisible = false;
        group.querySelectorAll<HTMLElement>('.rail-card').forEach((card) => {
          const name = (
            card.querySelector('.rail-card-name')?.textContent || ''
          ).toLowerCase();
          const subtitle = (
            card.querySelector('.rail-card-subtitle')?.textContent || ''
          ).toLowerCase();
          const match =
            !query || name.includes(query) || subtitle.includes(query);
          card.style.display = match ? '' : 'none';
          if (match) groupVisible = true;
        });
        group.style.display = groupVisible ? '' : 'none';
        if (groupVisible) anyVisible = true;
      });

    let emptyEl = railCategories.querySelector<HTMLElement>('.rail-empty');
    if (!anyVisible && query) {
      if (!emptyEl) {
        emptyEl = document.createElement('div');
        emptyEl.className = 'rail-empty';
        emptyEl.textContent = deps.t('workbench.noMatchingTools');
        railCategories.appendChild(emptyEl);
      }
    } else if (emptyEl) {
      emptyEl.remove();
    }
  };

  searchInput?.addEventListener('input', (e: Event) => {
    if ((e as any).isComposing) return;
    filterRail(searchInput.value);
  });
  searchInput?.addEventListener('compositionend', () => {
    filterRail(searchInput.value);
  });

  window.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    const isMac = navigator.userAgent.toUpperCase().includes('MAC');
    if ((e.ctrlKey && key === 'k') || (isMac && e.metaKey && key === 'k')) {
      e.preventDefault();
      if (!rail.classList.contains('rail-expanded')) setRailExpanded(true);
      searchInput?.focus();
    }
  });

  /* ---------- 卡片栏展开 / 收起 ---------- */

  const setRailExpanded = (expanded: boolean) => {
    rail.classList.toggle('rail-expanded', expanded);
    try {
      localStorage.setItem(RAIL_EXPANDED_KEY, JSON.stringify(expanded));
    } catch {
      /* localStorage 不可用时忽略 */
    }
  };

  let savedExpanded: boolean;
  try {
    savedExpanded = JSON.parse(
      localStorage.getItem(RAIL_EXPANDED_KEY) || 'false'
    );
  } catch {
    savedExpanded = false;
  }
  setRailExpanded(savedExpanded);

  /* ---------- 移动端抽屉 ---------- */

  let railExpandedBeforeMobileOpen = false;

  /** 当前是否处于移动端抽屉模式（与 CSS 的 `@media (max-width: 768px)` 同断点） */
  const isMobileRailMode = () =>
    window.matchMedia('(max-width: 768px)').matches;

  /**
   * 关闭移动端抽屉。
   *
   * 约束收在本函数内部而非各个调用点：抽屉态与桌面展开态共用 `rail-expanded`
   * 这一个类，`mobile-open` 只负责位移。因此「关抽屉」必须只在移动端生效——
   * 否则桌面端点开工具时，下面的 toggle 会把 `rail-expanded` 写回
   * `railExpandedBeforeMobileOpen`（该变量只在移动端打开抽屉时赋值，桌面端恒为
   * 初始值 false），把用户的展开态静默清掉，且不写 localStorage 导致刷新后也丢。
   * 放在这里，将来任何新增调用点都不会再踩这个坑。
   */
  const closeMobileRail = () => {
    if (!isMobileRailMode()) return;
    rail.classList.remove('mobile-open');
    // 还原打开抽屉前的展开/收起偏好
    rail.classList.toggle('rail-expanded', railExpandedBeforeMobileOpen);
    backdrop?.classList.remove('show');
  };

  const openMobileRail = () => {
    railExpandedBeforeMobileOpen = rail.classList.contains('rail-expanded');
    // 移动端抽屉宽度恒为展开态，必须带 rail-expanded 才显示完整卡片（图标+名称）
    rail.classList.add('mobile-open', 'rail-expanded');
    backdrop?.classList.add('show');
  };
  mobileRailBtn?.addEventListener('click', openMobileRail);
  topbarRailBtn?.addEventListener('click', openMobileRail);
  backdrop?.addEventListener('click', closeMobileRail);

  // 展开/收起按钮：桌面端收放卡片栏；手机端抽屉是覆盖式界面，折叠成图标无意义，点击视为关闭抽屉
  railToggle.addEventListener('click', () => {
    if (isMobileRailMode()) {
      closeMobileRail();
      return;
    }
    setRailExpanded(!rail.classList.contains('rail-expanded'));
  });

  /* ---------- 标签页 ---------- */

  /** 显示默认首页（保留标签页，仅切换视图） */
  const showHomeView = () => {
    activeTabId = null;
    setHomeVisible(true);
    tabs.forEach((entry) => {
      entry.tabEl.classList.remove('wb-tab-active');
      entry.panelEl.classList.remove('wb-panel-active');
    });
    document.title =
      deps.t('pageTitle') !== 'pageTitle'
        ? deps.t('pageTitle')
        : BASE_TITLE_FALLBACK;
    highlightActiveCard(null);
    dispatchSettled(false);
  };

  /**
   * 拦截 iframe 内指向站内首页的链接，
   * 改为在工作区内显示 TuHe 默认首页，避免工作台嵌套加载。
   */
  const wireIframeNavigation = (iframe: HTMLIFrameElement) => {
    try {
      const doc = iframe.contentDocument;
      if (!doc) return;
      const base = import.meta.env.BASE_URL || '/';
      doc.addEventListener('click', (e) => {
        const anchor = (e.target as HTMLElement | null)?.closest?.('a');
        if (!anchor) return;
        try {
          const url = new URL(anchor.href, doc.location.href);
          const path = url.pathname.replace(/\/+$/, '') || '/';
          const basePath = base.replace(/\/+$/, '') || '/';
          const isHome =
            url.origin === window.location.origin &&
            (path === basePath ||
              path === `${basePath}/index.html` ||
              (basePath === '/' && path === '/index.html'));
          if (isHome) {
            e.preventDefault();
            window.postMessage(
              { type: 'tuhe:show-home' },
              window.location.origin
            );
          }
        } catch {
          /* 无法解析的链接放行 */
        }
      });
    } catch {
      /* 跨域时跳过 */
    }
  };

  window.addEventListener('message', (e) => {
    if (
      e.origin === window.location.origin &&
      (e.data as { type?: string })?.type === 'tuhe:show-home'
    ) {
      showHomeView();
    }
  });

  const setHomeVisible = (visible: boolean) => {
    home.classList.toggle('hidden-home', !visible);
  };

  /**
   * 背景落定信号：ambient-bg 仅在「首页隐藏且工具面板已落定」时暂停流体/粒子。
   * 加载与入场动画期间背景持续流动，消除「背景已死、内容未到」的黑屏空窗；
   * 落定后照旧暂停省 GPU。
   */
  const dispatchSettled = (settled: boolean) => {
    window.dispatchEvent(
      new CustomEvent('tuhe:tool-settled', { detail: { settled } })
    );
  };

  const updateChrome = () => {
    tabBar.classList.toggle('has-tabs', tabs.size > 0);
    if (tabs.size === 0) {
      activeTabId = null;
      setHomeVisible(true);
      document.title =
        deps.t('pageTitle') !== 'pageTitle'
          ? deps.t('pageTitle')
          : BASE_TITLE_FALLBACK;
      highlightActiveCard(null);
      dispatchSettled(false);
    }
  };

  const highlightActiveCard = (toolId: string | null) => {
    railCategories
      .querySelectorAll<HTMLElement>('.rail-card')
      .forEach((card) => {
        card.classList.toggle(
          'rail-card-active',
          toolId !== null && card.dataset.toolId === toolId
        );
      });
  };

  const activateTab = (id: string) => {
    const tab = tabs.get(id);
    if (!tab) return;
    activeTabId = id;
    setHomeVisible(false);

    tabs.forEach((entry, entryId) => {
      entry.tabEl.classList.toggle('wb-tab-active', entryId === id);
      entry.panelEl.classList.toggle('wb-panel-active', entryId === id);
    });

    document.title = `${tab.title} · TuHe PDF`;
    highlightActiveCard(id);
    // 已加载面板：内容即时可见，背景可保持暂停；
    // 仍在加载的面板：恢复背景流动，直到内容浮现。
    dispatchSettled(tab.frameReady);
  };

  /**
   * 检测标签页内工具是否有未完成任务：
   * 处理中遮罩或工具注册的实时任务状态；未注册的页面沿用文件输入框检测。
   */
  const isTabBusy = (tab: TabEntry): boolean => {
    try {
      const win = tab.iframe.contentWindow as
        | (Window & { __tuheBusy?: boolean })
        | null;
      const doc = tab.iframe.contentDocument;
      if (!doc) return false;

      const loader = doc.getElementById('loader-modal');
      if (loader && !loader.classList.contains('hidden')) return true;

      const hasTask = win?.__tuheBusy;
      if (typeof hasTask === 'boolean') return hasTask;

      const hasFiles = Array.from(
        doc.querySelectorAll<HTMLInputElement>('input[type="file"]')
      ).some((input) => (input.files?.length || 0) > 0);
      if (hasFiles) return true;
    } catch {
      /* 跨域或加载失败时按空闲处理 */
    }
    return false;
  };

  /** 复用现有 warning-modal DOM 的确认弹窗 */
  const confirmDialog = (
    title: string,
    message: string,
    confirmText: string
  ): Promise<boolean> =>
    new Promise((resolve) => {
      const modal = document.getElementById('warning-modal');
      const titleEl = document.getElementById('warning-title');
      const messageEl = document.getElementById('warning-message');
      const cancelBtn = document.getElementById('warning-cancel-btn');
      const confirmBtn = document.getElementById('warning-confirm-btn');
      if (!modal || !titleEl || !messageEl || !cancelBtn || !confirmBtn) {
        resolve(window.confirm(`${title}\n${message}`));
        return;
      }

      titleEl.textContent = title;
      messageEl.textContent = message;
      confirmBtn.textContent = confirmText;
      cancelBtn.textContent = deps.t('common.cancel');

      const newCancel = cancelBtn.cloneNode(true) as HTMLElement;
      const newConfirm = confirmBtn.cloneNode(true) as HTMLElement;
      cancelBtn.replaceWith(newCancel);
      confirmBtn.replaceWith(newConfirm);

      const done = (result: boolean) => {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        resolve(result);
      };
      newCancel.addEventListener('click', () => done(false));
      newConfirm.addEventListener('click', () => done(true));

      modal.classList.remove('hidden');
      modal.classList.add('flex');
    });

  const destroyTab = (id: string) => {
    const tab = tabs.get(id);
    if (!tab) return;

    const wasActive = activeTabId === id;
    const returnsToHome = wasActive && tabs.size === 1;

    // 标签芯片：淡出 + 下沉的退出动画
    tab.tabEl.classList.add('closing');

    if (wasActive) {
      // 冻结面板尺寸：回到首页时标签栏会立即收起、工作区随之变高，
      // 冻结后退出中的 iframe 不会因容器变高而重排（避免可见的内容跳动）。
      const rect = tab.panelEl.getBoundingClientRect();
      tab.panelEl.style.width = `${rect.width}px`;
      tab.panelEl.style.height = `${rect.height}px`;
      tab.panelEl.style.right = 'auto';
      tab.panelEl.style.bottom = 'auto';
      // 旧面板淡出：层级低于即将淡入的新面板，但高于首页（具体见 CSS）
      tab.panelEl.classList.remove('wb-panel-active');
      tab.panelEl.classList.add('wb-panel-closing');
    }

    tabs.delete(id);
    // 原位替换中被关闭：其保留的旧面板一并清理，避免孤儿面板滞留。
    tab.supersedes?.remove();

    const removeClosingTab = () => {
      tab.tabEl.remove();
      tab.panelEl.remove();
    };

    // 关闭最后一个标签：回到首页。首页淡入与旧面板淡出交叉进行，
    // 标签栏立即收起，首页在全高工作区中直接居中，不会“先偏上再下移”。
    if (returnsToHome) {
      activeTabId = null;
      setHomeVisible(true);
      tabBar.classList.remove('has-tabs');
      document.title =
        deps.t('pageTitle') !== 'pageTitle'
          ? deps.t('pageTitle')
          : BASE_TITLE_FALLBACK;
      highlightActiveCard(null);
      dispatchSettled(false);
      window.setTimeout(removeClosingTab, 200);
      return;
    }

    // 关闭的是当前标签但仍有其它标签：切到相邻标签，
    // 新面板淡入覆盖正在淡出的旧面板，形成平滑的横向切换感。
    if (wasActive) {
      const remaining = Array.from(tabs.keys());
      if (remaining.length > 0) {
        activateTab(remaining[remaining.length - 1]);
      }
    }

    window.setTimeout(removeClosingTab, 200);
    updateChrome();
  };

  const closeTab = async (id: string) => {
    const tab = tabs.get(id);
    if (!tab) return;

    if (isTabBusy(tab)) {
      const confirmed = await confirmDialog(
        deps.t('workbench.closeTab'),
        deps.t('workbench.closeTabMessage', { title: tab.title }),
        deps.t('workbench.closeTabConfirm')
      );
      if (!confirmed) return;
    }
    destroyTab(id);
  };

  interface PageEntry {
    id: string;
    title: string;
    href: string;
    icon: string;
    /** 是工具卡片时传 toolId，用于卡片栏高亮 */
    toolId?: string;
  }

  /**
   * 通用标签页打开：工具页与静态页（关于/联系/许可）共用。
   * replaceTabId 传入时做原位替换：新标签直接占据旧标签的槽位，
   * 不走收起/追加动画，避免标签条上的位置跳动。
   */
  const openPage = (page: PageEntry, replaceTabId?: string) => {
    const existing = tabs.get(page.id);
    if (existing) {
      activateTab(page.id);
      closeMobileRail();
      return;
    }

    const { id, title, href, icon } = page;

    // 标签
    const tabEl = document.createElement('div');
    tabEl.className = 'wb-tab';
    if (replaceTabId) tabEl.classList.add('wb-tab-replace');
    tabEl.setAttribute('role', 'tab');
    tabEl.title = title;

    const tabIcon = document.createElement('i');
    tabIcon.className = icon.startsWith('ph-')
      ? `ph ${icon} wb-tab-icon`
      : 'wb-tab-icon';
    if (!icon.startsWith('ph-')) {
      tabIcon.setAttribute('data-lucide', icon);
    }

    const tabTitle = document.createElement('span');
    tabTitle.className = 'wb-tab-title';
    tabTitle.textContent = title;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'wb-tab-close';
    closeBtn.setAttribute(
      'aria-label',
      t('workbench.closeTabAria', {
        name: title,
        defaultValue: `Close ${title}`,
      })
    );
    closeBtn.innerHTML = '<i data-lucide="x" class="w-3.5 h-3.5"></i>';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      void closeTab(id);
    });

    tabEl.append(tabIcon, tabTitle, closeBtn);
    tabEl.addEventListener('click', () => activateTab(id));
    tabList.appendChild(tabEl);

    // 面板（iframe + 角落加载小签）。
    // iframe 就绪前不可见（见 CSS .wb-panel iframe）：工具页首帧会先画出
    // 自身实色底、随后才被 main.ts 透明化，藏到 load+首帧绘制完成后再淡入，
    // 物理性消除这次闪底；加载期间工作区透出持续流动的流体背景。
    const panelEl = document.createElement('div');
    panelEl.className = 'wb-panel';

    const loading = document.createElement('div');
    loading.className = 'wb-panel-loading';
    loading.setAttribute('role', 'status');
    loading.innerHTML = `<span class="wb-loading-spinner" aria-hidden="true"></span><p>${deps.t('common.loading')}</p>`;
    // 慢加载才出现提示：本地加载普遍快于最小过渡时长，多数点击全程无加载提示。
    let hintShownAt = 0;
    const hintTimer = window.setTimeout(() => {
      hintShownAt = performance.now();
      loading.classList.add('visible');
    }, LOADING_HINT_DELAY_MS);

    // 原位替换时保留的旧面板：新面板就绪后交叉淡出。
    let supersededPanel: HTMLElement | null = null;

    const openedAt = performance.now();
    const iframe = document.createElement('iframe');
    iframe.src = href;
    iframe.title = title;
    iframe.setAttribute('loading', 'lazy');
    iframe.addEventListener('load', () => {
      window.clearTimeout(hintTimer);
      // 小签从未出现：直接移除；已出现：至少停留满最小时长再淡出，防闪烁。
      if (hintShownAt) {
        const visibleFor = performance.now() - hintShownAt;
        window.setTimeout(
          () => {
            loading.classList.remove('visible');
            window.setTimeout(() => loading.remove(), 220);
          },
          Math.max(0, LOADING_HINT_MIN_VISIBLE_MS - visibleFor)
        );
      } else {
        loading.remove();
      }
      wireIframeNavigation(iframe);
      // 最小过渡时长：加载极快时也等首页退场完成后再入场，避免画面闪烁；
      // reduced-motion 下动画近乎瞬时，无需等待。
      const reduceMotion = window.matchMedia(
        '(prefers-reduced-motion: reduce)'
      ).matches;
      const readyDelay = reduceMotion
        ? 0
        : Math.max(0, MIN_TRANSITION_MS - (performance.now() - openedAt));
      window.setTimeout(() => {
        // 双 rAF：等浏览器真正绘制出首帧（embedded-tool 已生效）再淡入，
        // 避免闪出未就绪的画面。
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            panelEl.classList.add('wb-frame-ready');
            const entry = tabs.get(id);
            if (entry) entry.frameReady = true;
            if (supersededPanel) {
              const oldPanel = supersededPanel;
              supersededPanel = null;
              oldPanel.classList.remove('wb-panel-superseded');
              oldPanel.classList.add('wb-panel-closing');
              window.setTimeout(() => oldPanel.remove(), 220);
            }
            // 入场淡入结束：通知背景可以暂停（仅当仍是当前活动标签）。
            window.setTimeout(() => {
              if (activeTabId === id) dispatchSettled(true);
            }, 260);
          });
        });
      }, readyDelay);
    });

    panelEl.append(iframe, loading);

    if (replaceTabId) {
      const old = tabs.get(replaceTabId);
      tabs.delete(replaceTabId);
      if (old) {
        // 原位替换：标签位置、顺序完全不变，无位移动画
        old.tabEl.replaceWith(tabEl);
        // 折叠替换链：旧标签自身还在加载时，它保留的更旧面板直接移除
        old.supersedes?.remove();
        // 旧面板保留可见，直到新面板就绪再交叉淡出（见 wb-panel-superseded）
        old.panelEl.classList.remove('wb-panel-active');
        old.panelEl.classList.add('wb-panel-superseded');
        supersededPanel = old.panelEl;
        panelsHost.appendChild(panelEl);
      } else {
        tabList.appendChild(tabEl);
        panelsHost.appendChild(panelEl);
      }
    } else {
      tabList.appendChild(tabEl);
      panelsHost.appendChild(panelEl);
    }

    tabs.set(id, {
      id,
      title,
      icon,
      tabEl,
      panelEl,
      iframe,
      frameReady: false,
      supersedes: supersededPanel,
    });

    updateChrome();
    activateTab(id);
    refreshIcons();
    closeMobileRail();

    // 新增标签滚动到可见位置；原位替换位置不变，无需滚动
    if (!replaceTabId) {
      tabEl.scrollIntoView({ behavior: 'smooth', inline: 'nearest' });
    }
  };

  const openTab = (toolId: string) => {
    const tool = toolIndex.get(toolId);
    if (!tool) return;
    /**
     * 标签页复用：当前活动标签页没有任务（未上传文件、未在处理）时，
     * 原位替换它，避免空闲标签页不断累积；
     * 仅当活动标签页有任务时才新增标签页。点击同一工具仍只激活已有标签页。
     */
    let replaceTabId: string | undefined;
    if (activeTabId && activeTabId !== tool.id) {
      const activeTab = tabs.get(activeTabId);
      if (activeTab && !isTabBusy(activeTab)) {
        replaceTabId = activeTabId;
      }
    }
    openPage(
      {
        id: tool.id,
        title: translateToolName(tool),
        href: tool.href,
        icon: tool.icon,
        toolId: tool.id,
      },
      replaceTabId
    );
  };

  /* ---------- 顶部导航 ---------- */

  // 语言切换器（下拉方向默认向下，不会被卡片栏裁剪）
  const topbarLang = document.getElementById('topbar-lang-switcher');
  if (topbarLang) {
    topbarLang.appendChild(createLanguageSwitcher());
  }

  // 品牌：回到 TuHe 默认首页（保留已开标签页）
  document
    .getElementById('topbar-brand')
    ?.addEventListener('click', showHomeView);

  // 静态页（关于我们 / 联系我们 / 许可）：以标签页形式在工作区打开
  document.querySelectorAll<HTMLElement>('[data-page-tab]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      const { pageTab, pageTitle, pageIcon } = el.dataset;
      const href = el.getAttribute('href');
      if (!pageTab || !href) return;
      openPage({
        id: `page-${pageTab}`,
        title: pageTitle || el.textContent?.trim() || pageTab,
        href,
        icon: pageIcon || 'ph-file',
      });
    });
  });

  /* ---------- 默认首页快捷入口 ---------- */

  home.querySelectorAll<HTMLElement>('[data-open-tool]').forEach((el) => {
    el.addEventListener('click', () => {
      const toolId = el.dataset.openTool;
      if (toolId) openTab(toolId);
    });
  });

  const homeSearch = document.getElementById(
    'home-tool-search'
  ) as HTMLInputElement | null;
  const homeEmpty = document.getElementById('home-search-empty');
  const filterHomeTools = (value: string) => {
    const query = value.trim().toLocaleLowerCase();
    let visibleCount = 0;
    home.querySelectorAll<HTMLElement>('[data-home-tool]').forEach((tool) => {
      const matches =
        !query || (tool.textContent || '').toLocaleLowerCase().includes(query);
      tool.hidden = !matches;
      if (matches) visibleCount += 1;
    });
    homeEmpty?.classList.toggle('visible', visibleCount === 0);
  };
  homeSearch?.addEventListener('input', () =>
    filterHomeTools(homeSearch.value)
  );
  homeSearch?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    home.querySelector<HTMLElement>('[data-home-tool]:not([hidden])')?.click();
  });

  /* ---------- 初始化 ---------- */

  renderRail();
  updateChrome();

  /* URL 深链：?tool=<slug> 自动以标签页打开对应工具。
   * 入口是文档站（/docs/）正文中的工具链接（生成期改写为 /?tool=<slug>）。
   * 消费后清理查询参数，避免刷新或分享 URL 时重复打开。 */
  const toolSlug = new URLSearchParams(window.location.search)
    .get('tool')
    ?.trim()
    .toLowerCase();
  if (toolSlug) {
    const tool = toolIndex.get(toolSlug);
    if (tool && !deps.isToolDisabled(tool.id)) {
      openTab(tool.id);
    }
    const params = new URLSearchParams(window.location.search);
    params.delete('tool');
    const query = params.toString();
    window.history.replaceState(
      null,
      '',
      window.location.pathname +
        (query ? `?${query}` : '') +
        window.location.hash
    );
  }
};
