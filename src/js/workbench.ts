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
import {
  buildToolSearchIndex,
  searchToolIndex,
  type ToolSearchEntry,
} from './workbench-tool-search.js';
import {
  getTabActionTargets,
  reorderTabIds,
  type TabCloseMode,
} from './workbench-tab-ops.js';
import { resolveWorkbenchToolLink } from './workbench-links.js';
import {
  addRecentToolId,
  FAVORITE_TOOLS_KEY,
  loadToolIds,
  MAX_RECENT_TOOLS,
  mergeHomeShortcutIds,
  RECENT_TOOLS_KEY,
  sanitizeToolIds,
  saveToolIds,
  toggleFavoriteToolId,
  type ToolStorageLike,
} from './workbench-history.js';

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
  let closeHomeSearchDropdown: () => void = () => {};

  const toolIndex = new Map<string, WorkbenchTool>();
  categories.forEach((category) => {
    category.tools.forEach((tool) => {
      if (tool.href) toolIndex.set(tool.id, tool);
    });
  });

  const getToolStorage = (): ToolStorageLike | null => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  };
  const toolIdFilterOptions = (limit?: number) => ({
    isKnownTool: (id: string) => toolIndex.has(id),
    isToolDisabled: deps.isToolDisabled,
    limit,
  });
  let favoriteIds = sanitizeToolIds(
    loadToolIds(getToolStorage(), FAVORITE_TOOLS_KEY),
    toolIdFilterOptions()
  );
  let recentIds = sanitizeToolIds(
    loadToolIds(getToolStorage(), RECENT_TOOLS_KEY),
    toolIdFilterOptions(MAX_RECENT_TOOLS)
  );
  const railPinned = document.createElement('div');
  railPinned.id = 'rail-pinned';
  railPinned.className = 'rail-pinned';
  railPinned.hidden = true;
  railCategories.parentElement?.insertBefore(railPinned, railCategories);
  let pinnedHasItems = false;
  let renderPreferenceViews: () => void = () => {};

  const translateToolName = (tool: WorkbenchTool): string => {
    const key = toolTranslationKeys[tool.name];
    return key ? t(`${key}.name`) : tool.name;
  };

  const translateToolSubtitle = (tool: WorkbenchTool): string => {
    const key = toolTranslationKeys[tool.name];
    return key ? t(`${key}.subtitle`) : tool.subtitle || '';
  };

  const refreshIcons = () => createIcons({ icons });
  const prefersReducedMotion = () =>
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  /* ---------- 收起态玻璃提示 ---------- */

  document.getElementById('rail-glass-tooltip')?.remove();
  const railTooltip = document.createElement('div');
  railTooltip.id = 'rail-glass-tooltip';
  railTooltip.className = 'rail-tooltip';
  railTooltip.setAttribute('role', 'tooltip');
  railTooltip.hidden = true;
  const tooltipName = document.createElement('span');
  tooltipName.className = 'rail-tooltip-name';
  const tooltipSubtitle = document.createElement('span');
  tooltipSubtitle.className = 'rail-tooltip-subtitle';
  railTooltip.append(tooltipName, tooltipSubtitle);
  document.body.appendChild(railTooltip);
  let tooltipTarget: HTMLElement | null = null;

  const hideRailTooltip = () => {
    tooltipTarget?.removeAttribute('aria-describedby');
    tooltipTarget = null;
    railTooltip.classList.remove('is-visible');
    railTooltip.hidden = true;
  };

  const showRailTooltip = (card: HTMLElement) => {
    if (
      rail.classList.contains('rail-expanded') ||
      isMobileRailMode() ||
      !card.dataset.toolId
    ) {
      hideRailTooltip();
      return;
    }
    const tool = toolIndex.get(card.dataset.toolId);
    const name =
      card.querySelector('.rail-card-name')?.textContent?.trim() || '';
    const subtitle = tool
      ? translateToolSubtitle(tool)
      : card.querySelector('.rail-card-subtitle')?.textContent || '';
    tooltipName.textContent = name;
    tooltipSubtitle.textContent = subtitle || '';
    tooltipSubtitle.hidden = !subtitle;
    tooltipTarget?.removeAttribute('aria-describedby');
    tooltipTarget = card;
    card.setAttribute('aria-describedby', railTooltip.id);
    railTooltip.hidden = false;
    railTooltip.classList.add('is-visible');

    const rect = card.getBoundingClientRect();
    const tipW = railTooltip.offsetWidth || 210;
    const tipH = railTooltip.offsetHeight || 56;
    const viewportW = window.innerWidth || 1024;
    const viewportH = window.innerHeight || 768;
    const left = Math.max(8, Math.min(rect.right + 10, viewportW - tipW - 8));
    const top = Math.max(
      8,
      Math.min(rect.top + rect.height / 2 - tipH / 2, viewportH - tipH - 8)
    );
    railTooltip.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  };

  /* ---------- 卡片栏渲染 ---------- */

  const setStarIcon = (button: HTMLButtonElement, active: boolean) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('fill', active ? 'currentColor' : 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute(
      'd',
      'M12 3.6l2.55 5.17 5.7.83-4.12 4.02.97 5.68L12 16.65l-5.1 2.65.97-5.68-4.12-4.02 5.7-.83z'
    );
    svg.appendChild(path);
    button.replaceChildren(svg);
  };

  const syncFavoriteButton = (button: HTMLButtonElement, toolId: string) => {
    const tool = toolIndex.get(toolId);
    if (!tool) return;
    const active = favoriteIds.includes(toolId);
    const name = translateToolName(tool);
    const label = deps.t(
      active ? 'workbench.unfavoriteTool' : 'workbench.favoriteTool',
      { name }
    );
    button.classList.toggle('is-favorite', active);
    button.setAttribute('aria-pressed', String(active));
    button.setAttribute('aria-label', label);
    button.title = label;
    setStarIcon(button, active);
  };

  const syncAllFavoriteButtons = () => {
    document
      .querySelectorAll<HTMLButtonElement>('button[data-favorite-tool]')
      .forEach((button) => {
        const toolId = button.dataset.favoriteTool;
        if (toolId) syncFavoriteButton(button, toolId);
      });
  };

  const toggleFavorite = (toolId: string) => {
    const next = toggleFavoriteToolId(favoriteIds, toolId);
    favoriteIds = sanitizeToolIds(next.ids, toolIdFilterOptions());
    saveToolIds(getToolStorage(), FAVORITE_TOOLS_KEY, favoriteIds);
    hideRailTooltip();
    renderPreferenceViews();
  };

  const createFavoriteButton = (toolId: string, extraClass: string) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `${extraClass} rail-favorite-control`;
    button.dataset.favoriteTool = toolId;
    syncFavoriteButton(button, toolId);
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      toggleFavorite(toolId);
    });
    return button;
  };

  const createToolCard = (tool: WorkbenchTool): HTMLDivElement => {
    const card = document.createElement('div');
    card.className = 'rail-card';
    card.dataset.toolId = tool.id;

    const openButton = document.createElement('button');
    openButton.type = 'button';
    openButton.className = 'rail-card-main';
    const name = translateToolName(tool);
    const subtitle = translateToolSubtitle(tool);
    openButton.setAttribute(
      'aria-label',
      subtitle ? `${name} — ${subtitle}` : name
    );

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

    openButton.append(iconWrap, text);
    card.append(openButton, createFavoriteButton(tool.id, 'rail-fav-btn'));
    card.addEventListener('click', (event) => {
      if ((event.target as HTMLElement | null)?.closest('.rail-fav-btn'))
        return;
      hideRailTooltip();
      openTab(tool.id);
    });
    return card;
  };

  rail.addEventListener('pointerover', (event) => {
    if ((event as PointerEvent).pointerType === 'touch') return;
    if ((event.target as HTMLElement | null)?.closest('.rail-fav-btn')) {
      hideRailTooltip();
      return;
    }
    const card = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      '.rail-card'
    );
    if (
      card &&
      !card.contains((event as PointerEvent).relatedTarget as Node | null)
    ) {
      showRailTooltip(card);
    }
  });
  rail.addEventListener('pointerout', (event) => {
    const card = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      '.rail-card'
    );
    const next = (event as PointerEvent).relatedTarget as Node | null;
    if (card && (!next || !card.contains(next))) hideRailTooltip();
  });
  rail.addEventListener('focusin', (event) => {
    if ((event.target as HTMLElement | null)?.closest('.rail-fav-btn')) {
      hideRailTooltip();
      return;
    }
    const card = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      '.rail-card'
    );
    if (card) showRailTooltip(card);
  });
  rail.addEventListener('focusout', () => hideRailTooltip());
  railScroll?.addEventListener('scroll', hideRailTooltip, { passive: true });
  window.addEventListener('resize', hideRailTooltip);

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
      header.setAttribute('aria-expanded', 'true');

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
      toolsWrap.style.maxHeight = 'none';
      tools.forEach((tool) => toolsWrap.appendChild(createToolCard(tool)));

      let collapseTimer: number | undefined;
      header.addEventListener('click', () => {
        if (!isMobileRailMode() && !rail.classList.contains('rail-expanded')) {
          setRailExpanded(true);
          return;
        }
        window.clearTimeout(collapseTimer);
        const collapsed = !group.classList.contains('collapsed');
        group.classList.toggle('collapsed', collapsed);
        header.setAttribute('aria-expanded', String(!collapsed));
        if (prefersReducedMotion()) {
          toolsWrap.style.maxHeight = collapsed ? '0px' : 'none';
          return;
        }
        if (collapsed) {
          toolsWrap.style.maxHeight = `${toolsWrap.scrollHeight}px`;
          void toolsWrap.offsetHeight;
          toolsWrap.style.maxHeight = '0px';
        } else {
          toolsWrap.style.maxHeight = `${toolsWrap.scrollHeight}px`;
          collapseTimer = window.setTimeout(() => {
            if (!group.classList.contains('collapsed')) {
              toolsWrap.style.maxHeight = 'none';
            }
          }, 280);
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
          const toolId = card.dataset.toolId || '';
          const tool = toolIndex.get(toolId);
          const haystack = [
            card.querySelector('.rail-card-name')?.textContent || '',
            card.querySelector('.rail-card-subtitle')?.textContent || '',
            tool?.id || '',
          ]
            .join(' ')
            .toLowerCase();
          const match = !query || haystack.includes(query);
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

    railPinned.hidden = !pinnedHasItems || Boolean(query);
    const clearBtn = rail.querySelector<HTMLElement>('.rail-search-clear');
    clearBtn?.classList.toggle('hidden', !searchInput?.value);
  };

  if (searchInput?.parentElement && !rail.querySelector('.rail-search-clear')) {
    const railSearchClear = document.createElement('button');
    railSearchClear.type = 'button';
    railSearchClear.className = 'rail-search-clear hidden';
    railSearchClear.setAttribute('aria-label', deps.t('workbench.clearSearch'));
    railSearchClear.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>';
    searchInput.insertAdjacentElement('afterend', railSearchClear);
    railSearchClear.addEventListener('click', () => {
      if (!searchInput) return;
      searchInput.value = '';
      filterRail('');
      searchInput.focus();
    });
  }

  searchInput?.addEventListener('input', (e: Event) => {
    if ((e as InputEvent).isComposing) return;
    filterRail(searchInput.value);
  });
  searchInput?.addEventListener('compositionend', () => {
    filterRail(searchInput.value);
  });
  searchInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (searchInput.value) {
        searchInput.value = '';
        filterRail('');
      } else {
        searchInput.blur();
      }
    }
  });

  /* ---------- 卡片栏展开 / 收起 ---------- */

  const setRailExpanded = (expanded: boolean) => {
    rail.classList.toggle('rail-expanded', expanded);
    railToggle.setAttribute('aria-expanded', String(expanded));
    if (expanded) hideRailTooltip();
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
  let mobileRailOpener: HTMLElement | null = null;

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
  const closeMobileRail = (restoreFocus = false) => {
    if (!isMobileRailMode()) return;
    rail.classList.remove('mobile-open');
    // 还原打开抽屉前的展开/收起偏好
    rail.classList.toggle('rail-expanded', railExpandedBeforeMobileOpen);
    railToggle.setAttribute(
      'aria-expanded',
      String(railExpandedBeforeMobileOpen)
    );
    backdrop?.classList.remove('show');
    mobileRailBtn?.setAttribute('aria-expanded', 'false');
    topbarRailBtn?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) mobileRailOpener?.focus();
  };

  const openMobileRail = (opener?: HTMLElement | null) => {
    railExpandedBeforeMobileOpen = rail.classList.contains('rail-expanded');
    mobileRailOpener = opener || null;
    // 移动端抽屉宽度恒为展开态，必须带 rail-expanded 才显示完整卡片（图标+名称）
    rail.classList.add('mobile-open', 'rail-expanded');
    railToggle.setAttribute('aria-expanded', 'true');
    mobileRailBtn?.setAttribute('aria-expanded', 'true');
    topbarRailBtn?.setAttribute('aria-expanded', 'true');
    backdrop?.classList.add('show');
  };
  mobileRailBtn?.setAttribute('aria-controls', 'tool-rail');
  topbarRailBtn?.setAttribute('aria-controls', 'tool-rail');
  railToggle.setAttribute('aria-controls', 'rail-categories');
  mobileRailBtn?.addEventListener('click', () => openMobileRail(mobileRailBtn));
  topbarRailBtn?.addEventListener('click', () => openMobileRail(topbarRailBtn));
  backdrop?.addEventListener('click', () => closeMobileRail(false));

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && rail.classList.contains('mobile-open')) {
      event.preventDefault();
      closeMobileRail(true);
    }
  });

  // 展开/收起按钮：桌面端收放卡片栏；手机端抽屉是覆盖式界面，折叠成图标无意义，点击视为关闭抽屉
  railToggle.addEventListener('click', () => {
    if (isMobileRailMode()) {
      closeMobileRail(true);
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
      entry.tabEl.setAttribute('aria-selected', 'false');
      entry.tabEl.tabIndex = -1;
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
            return;
          }
          if (
            e.button !== 0 ||
            e.metaKey ||
            e.ctrlKey ||
            e.shiftKey ||
            e.altKey ||
            anchor.target === '_blank'
          ) {
            return;
          }
          const baseHref = doc.location.href.startsWith('about:')
            ? window.location.href
            : doc.location.href;
          const linkedToolId = resolveWorkbenchToolLink(
            anchor.getAttribute('href') || anchor.href,
            baseHref,
            window.location.origin,
            new Set(toolIndex.keys())
          );
          if (linkedToolId && !deps.isToolDisabled(linkedToolId)) {
            e.preventDefault();
            openTab(linkedToolId);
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
    if (!visible) closeHomeSearchDropdown();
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

  const updateTabOverflow = () => {
    const overflow = tabList.scrollWidth > tabList.clientWidth + 2;
    tabBar.classList.toggle('has-overflow', overflow);
    tabBar.classList.toggle(
      'has-overflow-start',
      overflow && tabList.scrollLeft > 2
    );
    tabBar.classList.toggle(
      'has-overflow-end',
      overflow &&
        tabList.scrollLeft + tabList.clientWidth < tabList.scrollWidth - 2
    );
  };

  const ensureTabVisible = (tabEl: HTMLElement) => {
    const listRect = tabList.getBoundingClientRect();
    const tabRect = tabEl.getBoundingClientRect();
    if (!listRect.width || !tabRect.width) return;
    if (
      tabRect.left >= listRect.left + 6 &&
      tabRect.right <= listRect.right - 6
    ) {
      return;
    }
    const delta =
      tabRect.left < listRect.left
        ? tabRect.left - listRect.left - 8
        : tabRect.right - listRect.right + 8;
    tabList.scrollTo({
      left: tabList.scrollLeft + delta,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  };

  tabList.addEventListener('scroll', updateTabOverflow, { passive: true });
  window.addEventListener('resize', updateTabOverflow);

  const syncTabBusyStates = () => {
    tabs.forEach((tab) => {
      const busy = isTabBusy(tab);
      tab.tabEl.classList.toggle('wb-tab-busy', busy);
      tab.tabEl.setAttribute('aria-busy', String(busy));
    });
  };

  let busyTimer: number | undefined;
  const syncBusyTimer = () => {
    if (tabs.size > 0 && busyTimer === undefined) {
      busyTimer = window.setInterval(syncTabBusyStates, 1200);
    } else if (tabs.size === 0 && busyTimer !== undefined) {
      window.clearInterval(busyTimer);
      busyTimer = undefined;
    }
  };

  const updateChrome = () => {
    tabBar.classList.toggle('has-tabs', tabs.size > 0);
    syncBusyTimer();
    syncTabBusyStates();
    updateTabOverflow();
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
    rail.querySelectorAll<HTMLElement>('.rail-card').forEach((card) => {
      const active = toolId !== null && card.dataset.toolId === toolId;
      card.classList.toggle('rail-card-active', active);
      const mainButton = card.querySelector<HTMLElement>('.rail-card-main');
      if (active) {
        card.setAttribute('aria-current', 'page');
        mainButton?.setAttribute('aria-current', 'page');
      } else {
        card.removeAttribute('aria-current');
        mainButton?.removeAttribute('aria-current');
      }
    });
  };

  const activateTab = (id: string) => {
    const tab = tabs.get(id);
    if (!tab) return;
    activeTabId = id;
    setHomeVisible(false);

    tabs.forEach((entry, entryId) => {
      const active = entryId === id;
      entry.tabEl.classList.toggle('wb-tab-active', active);
      entry.tabEl.setAttribute('aria-selected', String(active));
      entry.tabEl.tabIndex = active ? 0 : -1;
      entry.panelEl.classList.toggle('wb-panel-active', active);
    });

    ensureTabVisible(tab.tabEl);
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
      newCancel.style.display = '';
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

    const tabIds = Array.from(tabs.keys());
    const closingIndex = tabIds.indexOf(id);
    const wasActive = activeTabId === id;
    const returnsToHome = wasActive && tabs.size === 1;

    // 标签芯片：淡出 + 收束的退出动画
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
      updateTabOverflow();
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
      syncBusyTimer();
      window.setTimeout(removeClosingTab, 180);
      return;
    }

    // 关闭的是当前标签但仍有其它标签：切到相邻标签，
    // 新面板淡入覆盖正在淡出的旧面板，形成平滑的横向切换感。
    if (wasActive) {
      const remaining = Array.from(tabs.keys());
      if (remaining.length > 0) {
        const nextIndex = Math.min(
          Math.max(closingIndex, 0),
          remaining.length - 1
        );
        activateTab(remaining[nextIndex]);
      }
    }

    syncBusyTimer();
    window.setTimeout(removeClosingTab, 180);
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

  const currentTabIds = () => Array.from(tabs.keys());
  let draggedTabId: string | null = null;
  let suppressTabClickUntil = 0;

  const tabMenu = document.createElement('div');
  tabMenu.id = 'wb-tab-context-menu';
  tabMenu.className = 'wb-tab-menu';
  tabMenu.setAttribute('role', 'menu');
  tabMenu.setAttribute('aria-label', deps.t('workbench.tabMenuAria'));
  tabMenu.hidden = true;

  const menuItems = new Map<TabCloseMode, HTMLButtonElement>();
  (
    [
      { mode: 'current', labelKey: 'workbench.closeCurrentTab' },
      { mode: 'others', labelKey: 'workbench.closeOtherTabs' },
      { mode: 'right', labelKey: 'workbench.closeTabsToRight' },
      { mode: 'all', labelKey: 'workbench.closeAllTabs' },
    ] as Array<{ mode: TabCloseMode; labelKey: string }>
  ).forEach(({ mode, labelKey }) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'wb-tab-menu-item';
    item.dataset.menuAction = mode;
    item.setAttribute('role', 'menuitem');
    item.textContent = deps.t(labelKey);
    item.addEventListener('click', () => {
      if (tabMenuTargetId) void closeTabsByMode(mode, tabMenuTargetId);
    });
    menuItems.set(mode, item);
    tabMenu.appendChild(item);
  });
  document.body.appendChild(tabMenu);

  const tabOverflowBtn = document.createElement('button');
  tabOverflowBtn.type = 'button';
  tabOverflowBtn.className = 'wb-tab-overflow-btn';
  tabOverflowBtn.setAttribute('aria-label', deps.t('workbench.tabMenuAria'));
  tabOverflowBtn.title = deps.t('workbench.tabMenuAria');
  tabOverflowBtn.setAttribute('aria-haspopup', 'menu');
  tabOverflowBtn.setAttribute('aria-expanded', 'false');
  tabOverflowBtn.setAttribute('aria-controls', tabMenu.id);
  const overflowIcon = document.createElement('i');
  overflowIcon.className = 'ph ph-dots-three';
  overflowIcon.setAttribute('aria-hidden', 'true');
  tabOverflowBtn.appendChild(overflowIcon);
  tabBar.appendChild(tabOverflowBtn);

  let tabMenuTargetId: string | null = null;
  let batchCloseInProgress = false;

  const focusMenuItemAt = (index: number) => {
    const enabled = Array.from(menuItems.values()).filter(
      (item) => !item.disabled
    );
    if (enabled.length === 0) return;
    enabled[(index + enabled.length) % enabled.length]?.focus();
  };

  const closeTabMenu = (restoreFocus = false) => {
    if (tabMenu.hidden) return;
    tabMenu.hidden = true;
    tabOverflowBtn.setAttribute('aria-expanded', 'false');
    if (restoreFocus) {
      const focusId = tabMenuTargetId || activeTabId;
      tabs.get(focusId || '')?.tabEl.focus({ preventScroll: true });
    }
  };

  const openTabMenu = (
    targetId: string,
    clientX: number,
    clientY: number,
    focusFirst = true
  ) => {
    if (!tabs.has(targetId)) return;
    tabMenuTargetId = targetId;
    const ids = currentTabIds();
    const targetIndex = ids.indexOf(targetId);
    menuItems.get('others')!.disabled = ids.length <= 1;
    menuItems.get('right')!.disabled = targetIndex >= ids.length - 1;
    tabMenu.hidden = false;
    tabOverflowBtn.setAttribute('aria-expanded', 'true');
    const width = tabMenu.offsetWidth || 172;
    const height = tabMenu.offsetHeight || 160;
    const viewportW = window.innerWidth || 1024;
    const viewportH = window.innerHeight || 768;
    tabMenu.style.left = `${Math.max(8, Math.min(clientX, viewportW - width - 8))}px`;
    tabMenu.style.top = `${Math.max(8, Math.min(clientY, viewportH - height - 8))}px`;
    if (focusFirst) {
      const firstEnabled = Array.from(menuItems.values()).find(
        (item) => !item.disabled
      );
      firstEnabled?.focus();
    }
  };

  tabOverflowBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!tabMenu.hidden && tabMenuTargetId === activeTabId) {
      closeTabMenu(false);
      return;
    }
    const targetId = activeTabId || currentTabIds()[0];
    if (!targetId) return;
    const rect = tabOverflowBtn.getBoundingClientRect();
    openTabMenu(targetId, rect.right, rect.bottom + 4);
  });

  tabMenu.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const enabled = Array.from(menuItems.values()).filter(
      (item) => !item.disabled
    );
    const current = enabled.indexOf(
      document.activeElement as HTMLButtonElement
    );
    focusMenuItemAt(current + (event.key === 'ArrowDown' ? 1 : -1));
  });

  document.addEventListener('pointerdown', (event) => {
    if (tabMenu.hidden) return;
    const target = event.target as Node | null;
    if (
      target &&
      (tabMenu.contains(target) || tabOverflowBtn.contains(target))
    ) {
      return;
    }
    closeTabMenu(false);
  });

  document.addEventListener(
    'keydown',
    (event) => {
      if (tabMenu.hidden || event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeTabMenu(true);
    },
    true
  );

  window.addEventListener('resize', () => closeTabMenu(false));

  async function closeTabsByMode(mode: TabCloseMode, targetId: string) {
    closeTabMenu(false);
    if (batchCloseInProgress) return;
    batchCloseInProgress = true;
    try {
      const targets = getTabActionTargets(currentTabIds(), targetId, mode);
      for (const id of targets) {
        if (!tabs.has(id)) continue;
        await closeTab(id);
      }
      if ((mode === 'others' || mode === 'right') && tabs.has(targetId)) {
        activateTab(targetId);
      } else if (
        mode === 'all' &&
        tabs.size > 0 &&
        (!activeTabId || !tabs.has(activeTabId))
      ) {
        const firstRemaining = currentTabIds()[0];
        if (firstRemaining) activateTab(firstRemaining);
      }
      updateChrome();
    } finally {
      batchCloseInProgress = false;
    }
  }

  const clearDropIndicators = () => {
    tabList
      .querySelectorAll('.wb-tab-drop-before')
      .forEach((el) => el.classList.remove('wb-tab-drop-before'));
  };

  const getOtherTabElements = (sourceId: string) =>
    Array.from(tabList.querySelectorAll<HTMLElement>('.wb-tab')).filter(
      (el) => el.dataset.tabId !== sourceId && !el.classList.contains('closing')
    );

  const computeDropIndex = (sourceId: string, clientX: number) => {
    const others = getOtherTabElements(sourceId);
    for (let i = 0; i < others.length; i += 1) {
      const rect = others[i].getBoundingClientRect();
      if (clientX < rect.left + rect.width / 2) return i;
    }
    return others.length;
  };

  const applyTabReorder = (sourceId: string, targetIndex: number) => {
    const before = currentTabIds();
    const next = reorderTabIds(before, sourceId, targetIndex);
    if (next.every((id, index) => id === before[index])) return;
    const orderedEntries = next
      .map((id) => tabs.get(id))
      .filter((entry): entry is TabEntry => Boolean(entry));
    tabs.clear();
    orderedEntries.forEach((entry) => tabs.set(entry.id, entry));
    orderedEntries.forEach((entry) => tabList.appendChild(entry.tabEl));
    updateTabOverflow();
  };

  tabList.addEventListener('dragstart', (event) => {
    const tabEl = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      '.wb-tab'
    );
    const sourceId = tabEl?.dataset.tabId;
    if (!tabEl || !sourceId || tabEl.classList.contains('closing')) {
      event.preventDefault();
      return;
    }
    closeTabMenu(false);
    draggedTabId = sourceId;
    tabEl.classList.add('wb-tab-dragging');
    event.dataTransfer?.setData('text/plain', sourceId);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  });

  tabList.addEventListener('dragover', (event) => {
    if (!draggedTabId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    clearDropIndicators();
    const insertIndex = computeDropIndex(draggedTabId, event.clientX);
    getOtherTabElements(draggedTabId)[insertIndex]?.classList.add(
      'wb-tab-drop-before'
    );
  });

  tabList.addEventListener('drop', (event) => {
    if (!draggedTabId) return;
    event.preventDefault();
    const sourceId = draggedTabId;
    const insertIndex = computeDropIndex(sourceId, event.clientX);
    applyTabReorder(sourceId, insertIndex);
    suppressTabClickUntil = performance.now() + 200;
    draggedTabId = null;
    clearDropIndicators();
    tabList
      .querySelectorAll('.wb-tab-dragging')
      .forEach((el) => el.classList.remove('wb-tab-dragging'));
  });

  tabList.addEventListener('dragend', () => {
    draggedTabId = null;
    suppressTabClickUntil = performance.now() + 200;
    clearDropIndicators();
    tabList
      .querySelectorAll('.wb-tab-dragging')
      .forEach((el) => el.classList.remove('wb-tab-dragging'));
  });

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
    const tabDomId = `wb-tab-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
    const panelDomId = `wb-panel-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
    const tabEl = document.createElement('div');
    tabEl.className = 'wb-tab';
    tabEl.id = tabDomId;
    tabEl.dataset.tabId = id;
    tabEl.draggable = true;
    if (replaceTabId) tabEl.classList.add('wb-tab-replace');
    tabEl.setAttribute('role', 'tab');
    tabEl.setAttribute('aria-selected', 'false');
    tabEl.setAttribute('aria-controls', panelDomId);
    tabEl.tabIndex = -1;
    tabEl.title = title;

    const iconWrap = document.createElement('span');
    iconWrap.className = 'wb-tab-icon-wrap';
    iconWrap.setAttribute('aria-hidden', 'true');

    const tabIcon = document.createElement('i');
    tabIcon.className = icon.startsWith('ph-')
      ? `ph ${icon} wb-tab-icon`
      : 'wb-tab-icon';
    if (!icon.startsWith('ph-')) {
      tabIcon.setAttribute('data-lucide', icon);
    }

    const statusDot = document.createElement('span');
    statusDot.className = 'wb-tab-status';
    const busyHint =
      deps.t('workbench.tabBusyHint') !== 'workbench.tabBusyHint'
        ? deps.t('workbench.tabBusyHint')
        : 'Task in progress or unsaved work';
    statusDot.title = busyHint;
    iconWrap.append(tabIcon, statusDot);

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

    tabEl.append(iconWrap, tabTitle, closeBtn);
    tabEl.addEventListener('click', () => {
      if (performance.now() < suppressTabClickUntil) return;
      activateTab(id);
    });
    tabEl.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      openTabMenu(id, event.clientX, event.clientY);
    });
    tabEl.addEventListener('mousedown', (event) => {
      if (event.button === 1) event.preventDefault();
    });
    tabEl.addEventListener('auxclick', (event) => {
      if (event.button !== 1) return;
      event.preventDefault();
      void closeTab(id);
    });
    tabEl.addEventListener('keydown', (event) => {
      if (event.target !== tabEl) return;
      const tabIds = Array.from(tabs.keys());
      const index = tabIds.indexOf(id);
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        const step = event.key === 'ArrowRight' ? 1 : -1;
        const nextId = tabIds[(index + step + tabIds.length) % tabIds.length];
        if (nextId) {
          activateTab(nextId);
          tabs.get(nextId)?.tabEl.focus();
        }
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        const targetId =
          event.key === 'Home' ? tabIds[0] : tabIds[tabIds.length - 1];
        if (targetId) {
          activateTab(targetId);
          tabs.get(targetId)?.tabEl.focus();
        }
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        activateTab(id);
      } else if (event.key === 'Delete') {
        event.preventDefault();
        void closeTab(id);
      }
    });
    tabList.appendChild(tabEl);

    // 面板（iframe + 角落加载小签）。
    // iframe 就绪前不可见（见 CSS .wb-panel iframe）：工具页首帧会先画出
    // 自身实色底、随后才被 main.ts 透明化，藏到 load+首帧绘制完成后再淡入，
    // 物理性消除这次闪底；加载期间工作区透出持续流动的流体背景。
    const panelEl = document.createElement('div');
    panelEl.className = 'wb-panel';
    panelEl.id = panelDomId;
    panelEl.setAttribute('role', 'tabpanel');
    panelEl.setAttribute('aria-labelledby', tabDomId);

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
      syncTabBusyStates();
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
    if (!deps.isToolDisabled(tool.id)) {
      recentIds = addRecentToolId(recentIds, tool.id, MAX_RECENT_TOOLS);
      recentIds = sanitizeToolIds(
        recentIds,
        toolIdFilterOptions(MAX_RECENT_TOOLS)
      );
      saveToolIds(getToolStorage(), RECENT_TOOLS_KEY, recentIds);
      renderPreferenceViews();
    }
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

  home
    .querySelectorAll<HTMLElement>('.tuhe-quick-card[data-open-tool]')
    .forEach((card) => {
      const toolId = card.dataset.openTool;
      if (!toolId || !toolIndex.has(toolId)) return;
      const wrapper = document.createElement('div');
      wrapper.className = 'tuhe-quick-item';
      card.parentNode?.insertBefore(wrapper, card);
      wrapper.appendChild(card);
      wrapper.appendChild(createFavoriteButton(toolId, 'tuhe-quick-fav'));
    });

  const homeQuickGrid = home.querySelector<HTMLElement>('.tuhe-quick-grid');
  const homeShortcuts = document.createElement('div');
  homeShortcuts.className = 'tuhe-home-shortcuts';
  homeShortcuts.hidden = true;
  homeQuickGrid?.after(homeShortcuts);

  const renderPinnedGroups = () => {
    railPinned.textContent = '';
    const pickTools = (ids: string[]) =>
      ids
        .map((id) => toolIndex.get(id))
        .filter(
          (tool): tool is WorkbenchTool =>
            Boolean(tool) && !deps.isToolDisabled(tool!.id)
        );
    const groups = [
      {
        key: 'favorites',
        label: deps.t('workbench.favoritesGroup'),
        icon: 'ph-star',
        tools: pickTools(favoriteIds),
      },
      {
        key: 'recent',
        label: deps.t('workbench.recentGroup'),
        icon: 'ph-clock',
        tools: pickTools(recentIds),
      },
    ].filter((group) => group.tools.length > 0);

    pinnedHasItems = groups.length > 0;
    railPinned.hidden = !pinnedHasItems || Boolean(searchInput?.value.trim());
    groups.forEach((group) => {
      const section = document.createElement('div');
      section.className = 'rail-pinned-group';
      section.dataset.pinnedGroup = group.key;

      const header = document.createElement('div');
      header.className = 'rail-pinned-header';
      const headerIcon = document.createElement('i');
      headerIcon.className = `ph ${group.icon}`;
      headerIcon.setAttribute('aria-hidden', 'true');
      const title = document.createElement('span');
      title.className = 'rail-pinned-title';
      title.textContent = group.label;
      header.append(headerIcon, title);

      const toolsWrap = document.createElement('div');
      toolsWrap.className = 'rail-pinned-tools';
      group.tools.forEach((tool) =>
        toolsWrap.appendChild(createToolCard(tool))
      );
      section.append(header, toolsWrap);
      railPinned.appendChild(section);
    });
  };

  const renderHomeShortcuts = () => {
    homeShortcuts.textContent = '';
    const ids = mergeHomeShortcutIds(favoriteIds, recentIds, 8).filter(
      (id) => toolIndex.has(id) && !deps.isToolDisabled(id)
    );
    homeShortcuts.hidden = ids.length === 0;
    if (ids.length === 0) return;

    const label = document.createElement('span');
    label.className = 'tuhe-home-shortcuts-label';
    label.textContent = deps.t('workbench.shortcutsRowLabel');

    const list = document.createElement('div');
    list.className = 'tuhe-home-shortcuts-list';
    ids.forEach((id) => {
      const tool = toolIndex.get(id)!;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'tuhe-home-shortcut-chip';
      chip.dataset.shortcutTool = id;
      if (tool.icon.startsWith('ph-')) {
        const icon = document.createElement('i');
        icon.className = `ph ${tool.icon}`;
        icon.setAttribute('aria-hidden', 'true');
        chip.appendChild(icon);
      }
      const text = document.createElement('span');
      text.textContent = translateToolName(tool);
      chip.appendChild(text);
      chip.addEventListener('click', () => openTab(id));
      list.appendChild(chip);
    });
    homeShortcuts.append(label, list);
  };

  renderPreferenceViews = () => {
    renderPinnedGroups();
    renderHomeShortcuts();
    syncAllFavoriteButtons();
    highlightActiveCard(activeTabId);
    refreshIcons();
  };

  const homeSearch = document.getElementById(
    'home-tool-search'
  ) as HTMLInputElement | null;
  const homeSearchWrap = homeSearch?.closest<HTMLElement>('.tuhe-search');
  const homeSearchKbd =
    homeSearchWrap?.querySelector<HTMLElement>('.tuhe-search-kbd');
  const homeSearchClear = document.getElementById('home-search-clear');
  const isMacPlatform = navigator.userAgent.toUpperCase().includes('MAC');

  if (homeSearchKbd) {
    homeSearchKbd.textContent = isMacPlatform ? '⌘ K' : 'Ctrl K';
  }

  const homeSearchIndex = buildToolSearchIndex(categories, {
    translateToolName,
    translateToolSubtitle,
    translateCategoryName: (category) => {
      const categoryKey = categoryTranslationKeys[category.name];
      return categoryKey ? t(categoryKey) : category.name;
    },
    isToolDisabled: deps.isToolDisabled,
  });
  const homeSearchResults = document.createElement('div');
  homeSearchResults.id = 'home-search-results';
  homeSearchResults.className = 'tuhe-search-results';
  homeSearchResults.setAttribute('role', 'listbox');
  homeSearchResults.setAttribute(
    'aria-label',
    deps.t('workbench.searchResultsAria')
  );
  homeSearchResults.hidden = true;
  homeSearchWrap?.appendChild(homeSearchResults);
  homeSearch?.setAttribute('role', 'combobox');
  homeSearch?.setAttribute('aria-autocomplete', 'list');
  homeSearch?.setAttribute('aria-expanded', 'false');
  homeSearch?.setAttribute('aria-controls', homeSearchResults.id);

  let homeSearchMatches: ToolSearchEntry[] = [];
  let activeSearchIndex = -1;

  const syncHomeSearchClear = () => {
    const hasValue = Boolean(homeSearch?.value);
    homeSearchClear?.classList.toggle('hidden', !hasValue);
    homeSearchWrap?.classList.toggle('has-value', hasValue);
  };

  const closeResults = () => {
    homeSearchResults.hidden = true;
    homeSearch?.setAttribute('aria-expanded', 'false');
    homeSearch?.removeAttribute('aria-activedescendant');
    homeSearchMatches = [];
    activeSearchIndex = -1;
  };
  closeHomeSearchDropdown = closeResults;

  const updateActiveSearchOption = () => {
    const options = Array.from(
      homeSearchResults.querySelectorAll<HTMLElement>('[role="option"]')
    );
    options.forEach((option, index) => {
      const active = index === activeSearchIndex;
      option.classList.toggle('is-active', active);
      option.setAttribute('aria-selected', String(active));
      if (active) option.scrollIntoView?.({ block: 'nearest' });
    });
    const current = options[activeSearchIndex];
    if (current) {
      homeSearch?.setAttribute('aria-activedescendant', current.id);
    } else {
      homeSearch?.removeAttribute('aria-activedescendant');
    }
  };

  const openHomeSearchTool = (toolId: string) => {
    if (!toolIndex.has(toolId) || deps.isToolDisabled(toolId)) return;
    closeResults();
    openTab(toolId);
  };

  const renderHomeSearchResults = () => {
    if (!homeSearch || !homeSearch.value.trim()) {
      closeResults();
      return;
    }
    homeSearchMatches = searchToolIndex(homeSearchIndex, homeSearch.value, 10);
    activeSearchIndex = homeSearchMatches.length > 0 ? 0 : -1;
    homeSearchResults.textContent = '';
    homeSearchResults.hidden = false;
    homeSearch.setAttribute('aria-expanded', 'true');

    if (homeSearchMatches.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'tuhe-search-empty';
      empty.setAttribute('role', 'status');
      empty.textContent = deps.t('workbench.searchNoResults');
      homeSearchResults.appendChild(empty);
      updateActiveSearchOption();
      return;
    }

    homeSearchMatches.forEach((entry, index) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'tuhe-search-option';
      option.id = `home-search-option-${entry.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');

      const iconWrap = document.createElement('span');
      iconWrap.className = 'tuhe-search-option-icon';
      iconWrap.setAttribute('aria-hidden', 'true');
      const icon = document.createElement('i');
      if (entry.icon.startsWith('ph-')) {
        icon.className = `ph ${entry.icon}`;
      } else {
        icon.className = 'w-4 h-4';
        icon.setAttribute('data-lucide', entry.icon);
      }
      iconWrap.appendChild(icon);

      const textWrap = document.createElement('span');
      textWrap.className = 'tuhe-search-option-text';
      const nameEl = document.createElement('span');
      nameEl.className = 'tuhe-search-option-name';
      nameEl.textContent = entry.name;
      textWrap.appendChild(nameEl);
      if (entry.subtitle) {
        const subEl = document.createElement('span');
        subEl.className = 'tuhe-search-option-subtitle';
        subEl.textContent = entry.subtitle;
        textWrap.appendChild(subEl);
      }

      const categoryEl = document.createElement('span');
      categoryEl.className = 'tuhe-search-option-category';
      categoryEl.textContent = entry.categoryLabel;

      option.append(iconWrap, textWrap, categoryEl);
      option.addEventListener('mousedown', (event) => event.preventDefault());
      option.addEventListener('mousemove', () => {
        if (activeSearchIndex !== index) {
          activeSearchIndex = index;
          updateActiveSearchOption();
        }
      });
      option.addEventListener('click', () => openHomeSearchTool(entry.id));
      homeSearchResults.appendChild(option);
    });

    refreshIcons();
    updateActiveSearchOption();
  };

  const readLocaleValue = (source: unknown, pathKey: string): string => {
    let current: unknown = source;
    for (const segment of pathKey.split('.')) {
      if (!current || typeof current !== 'object') return '';
      current = (current as Record<string, unknown>)[segment];
    }
    return typeof current === 'string' ? current : '';
  };

  const storedLang = (() => {
    try {
      return localStorage.getItem('i18nextLng') || '';
    } catch {
      return '';
    }
  })();
  const documentLang = (document.documentElement.lang || '').toLowerCase();
  const currentLang =
    documentLang.startsWith('en') || documentLang.startsWith('zh')
      ? documentLang
      : (storedLang || documentLang || 'zh').toLowerCase();
  const otherLang = currentLang.startsWith('en') ? 'zh' : 'en';
  let otherLocaleLoaded = false;
  let otherLocalePromise: Promise<void> | null = null;

  const ensureOtherLocaleTerms = () => {
    if (otherLocaleLoaded || otherLocalePromise) return;
    otherLocalePromise = Promise.resolve()
      .then(() =>
        fetch(`${import.meta.env.BASE_URL}locales/${otherLang}/tools.json`)
      )
      .then((response) => {
        if (!response.ok) throw new Error('Locale request failed');
        return response.json() as Promise<Record<string, unknown>>;
      })
      .then((data) => {
        homeSearchIndex.forEach((entry) => {
          const rawTool = toolIndex.get(entry.id);
          const toolKey = rawTool && toolTranslationKeys[rawTool.name];
          const toolPath = toolKey
            ?.replace(/^tools:/, '')
            .replace(/^common:/, '');
          const altName = toolPath
            ? readLocaleValue(data, `${toolPath}.name`)
            : '';
          const altSubtitle = toolPath
            ? readLocaleValue(data, `${toolPath}.subtitle`)
            : '';
          const catKey = categoryTranslationKeys[entry.category];
          const catPath = catKey
            ?.replace(/^tools:/, '')
            .replace(/^common:/, '');
          const altCategory = catPath ? readLocaleValue(data, catPath) : '';
          entry.aliases = Array.from(
            new Set([...entry.aliases, altName].filter(Boolean))
          );
          entry.details = Array.from(
            new Set(
              [...entry.details, altSubtitle, altCategory].filter(Boolean)
            )
          );
        });
        otherLocaleLoaded = true;
      })
      .catch(() => {
        otherLocaleLoaded = false;
      })
      .finally(() => {
        otherLocalePromise = null;
        if (
          otherLocaleLoaded &&
          homeSearch?.value.trim() &&
          !homeSearchResults.hidden
        ) {
          renderHomeSearchResults();
        }
      });
  };

  homeSearch?.addEventListener('input', (event) => {
    if ((event as InputEvent).isComposing) return;
    syncHomeSearchClear();
    renderHomeSearchResults();
    if (homeSearch.value.trim()) ensureOtherLocaleTerms();
  });
  homeSearch?.addEventListener('compositionend', () => {
    syncHomeSearchClear();
    renderHomeSearchResults();
    if (homeSearch.value.trim()) ensureOtherLocaleTerms();
  });
  homeSearch?.addEventListener('focus', () => {
    if (homeSearch.value.trim()) {
      renderHomeSearchResults();
      ensureOtherLocaleTerms();
    }
  });
  homeSearch?.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!homeSearch.value.trim()) return;
      event.preventDefault();
      if (homeSearchResults.hidden) {
        renderHomeSearchResults();
        return;
      }
      if (homeSearchMatches.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      activeSearchIndex =
        (activeSearchIndex + step + homeSearchMatches.length) %
        homeSearchMatches.length;
      updateActiveSearchOption();
    } else if (event.key === 'Enter') {
      if (!homeSearch.value.trim()) return;
      event.preventDefault();
      if (homeSearchResults.hidden) renderHomeSearchResults();
      const target =
        homeSearchMatches[activeSearchIndex] || homeSearchMatches[0];
      if (target) openHomeSearchTool(target.id);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!homeSearchResults.hidden) {
        closeResults();
      } else if (homeSearch.value) {
        homeSearch.value = '';
        syncHomeSearchClear();
      } else {
        homeSearch.blur();
      }
    } else if (event.key === 'Tab') {
      closeResults();
    }
  });

  document.addEventListener('pointerdown', (event) => {
    const target = event.target as Node | null;
    if (homeSearchWrap && target && !homeSearchWrap.contains(target)) {
      closeResults();
    }
  });

  homeSearchClear?.addEventListener('click', () => {
    if (!homeSearch) return;
    homeSearch.value = '';
    closeResults();
    syncHomeSearchClear();
    homeSearch.focus();
  });

  homeQuickGrid?.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    const card = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      '.tuhe-quick-card'
    );
    if (!card) return;
    const rect = card.getBoundingClientRect();
    card.style.setProperty(
      '--spot-x',
      `${Math.round(event.clientX - rect.left)}px`
    );
    card.style.setProperty(
      '--spot-y',
      `${Math.round(event.clientY - rect.top)}px`
    );
  });

  homeQuickGrid?.addEventListener('keydown', (event) => {
    const keys = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'];
    if (!keys.includes(event.key)) return;
    const cards = Array.from(
      homeQuickGrid.querySelectorAll<HTMLElement>(
        '[data-home-tool]:not([hidden])'
      )
    );
    const current = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      '[data-home-tool]'
    );
    const index = cards.indexOf(current as HTMLElement);
    if (index < 0) return;
    event.preventDefault();
    const columns = Math.max(
      1,
      getComputedStyle(homeQuickGrid)
        .gridTemplateColumns.split(' ')
        .filter(Boolean).length || 4
    );
    const step =
      event.key === 'ArrowRight'
        ? 1
        : event.key === 'ArrowLeft'
          ? -1
          : event.key === 'ArrowDown'
            ? columns
            : -columns;
    cards[Math.max(0, Math.min(cards.length - 1, index + step))]?.focus();
  });

  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    const modifier = isMacPlatform ? event.metaKey : event.ctrlKey;
    const homeVisible = !home.classList.contains('hidden-home');
    if (modifier && key === 'k') {
      event.preventDefault();
      if (homeVisible && homeSearch) {
        homeSearch.focus();
        homeSearch.select();
      } else if (searchInput) {
        if (!rail.classList.contains('rail-expanded')) setRailExpanded(true);
        searchInput.focus();
        searchInput.select();
      }
    } else if (
      event.key === '/' &&
      homeVisible &&
      homeSearch &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      event.preventDefault();
      homeSearch.focus();
    }
  });

  const complianceBar = document.getElementById('workbench-compliance');
  if (complianceBar && typeof ResizeObserver !== 'undefined') {
    const syncFooterHeight = () => {
      document.documentElement.style.setProperty(
        '--workbench-footer-h',
        `${complianceBar.offsetHeight}px`
      );
    };
    new ResizeObserver(syncFooterHeight).observe(complianceBar);
    syncFooterHeight();
  }

  /* ---------- 初始化 ---------- */

  renderRail();
  renderPreferenceViews();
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
