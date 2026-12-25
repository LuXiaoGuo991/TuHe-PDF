import {
  supportedLanguages,
  languageNames,
  getLanguageFromUrl,
  changeLanguage,
  t,
} from './i18n';

let menuSequence = 0;

export const createLanguageSwitcher = (): HTMLElement => {
  const currentLang = getLanguageFromUrl();
  const reduceMotion = () =>
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  const container = document.createElement('div');
  container.className = 'language-switcher';
  if (!document.getElementById('language-switcher')) {
    container.id = 'language-switcher';
  }

  const menuId = `language-switcher-menu-${++menuSequence}`;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'language-switcher-button';
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', menuId);

  const textSpan = document.createElement('span');
  textSpan.className = 'language-switcher-current';
  textSpan.textContent = languageNames[currentLang];

  const chevron = document.createElement('svg');
  chevron.className = 'language-switcher-chevron';
  chevron.setAttribute('fill', 'none');
  chevron.setAttribute('stroke', 'currentColor');
  chevron.setAttribute('aria-hidden', 'true');
  chevron.setAttribute('viewBox', '0 0 24 24');
  chevron.innerHTML =
    '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path>';

  button.append(textSpan, chevron);

  const dropdown = document.createElement('div');
  dropdown.id = menuId;
  dropdown.className = 'language-switcher-menu hidden';
  dropdown.setAttribute('role', 'menu');
  const menuLabel =
    t('nav.language') !== 'nav.language' ? t('nav.language') : 'Language';
  dropdown.setAttribute('aria-label', menuLabel);

  const list = document.createElement('div');
  list.className = 'language-switcher-options';
  list.setAttribute('role', 'none');

  const options: HTMLButtonElement[] = [];
  supportedLanguages.forEach((lang) => {
    const isActive = lang === currentLang;
    const option = document.createElement('button');
    option.type = 'button';
    option.className = `language-switcher-option${isActive ? ' is-active' : ''}`;
    option.setAttribute('role', 'menuitemradio');
    option.setAttribute('aria-checked', String(isActive));
    option.dataset.lang = lang;

    const name = document.createElement('span');
    name.className = 'language-switcher-option-name';
    name.textContent = languageNames[lang];

    const check = document.createElement('span');
    check.className = 'language-switcher-check';
    check.setAttribute('aria-hidden', 'true');
    check.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

    option.append(name, check);
    option.addEventListener('click', (event) => {
      event.stopPropagation();
      if (lang !== currentLang) {
        changeLanguage(lang);
      } else {
        closeMenu({ restoreFocus: true });
      }
    });
    option.addEventListener('keydown', (event) => {
      const index = options.indexOf(option);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        options[(index + step + options.length) % options.length]?.focus();
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        options[event.key === 'Home' ? 0 : options.length - 1]?.focus();
      }
    });

    options.push(option);
    list.appendChild(option);
  });

  dropdown.appendChild(list);
  container.append(button, dropdown);

  let closeTimer: number | undefined;

  const openMenu = () => {
    window.clearTimeout(closeTimer);
    dropdown.classList.remove('hidden', 'is-closing');
    container.classList.add('is-open');
    button.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => {
      (
        options.find((item) => item.dataset.lang === currentLang) || options[0]
      )?.focus();
    });
  };

  const closeMenu = (
    optionsArg: { restoreFocus?: boolean; immediate?: boolean } = {}
  ) => {
    if (dropdown.classList.contains('hidden')) return;
    window.clearTimeout(closeTimer);
    container.classList.remove('is-open');
    button.setAttribute('aria-expanded', 'false');

    const finish = () => {
      dropdown.classList.add('hidden');
      dropdown.classList.remove('is-closing');
    };

    if (optionsArg.immediate || reduceMotion()) {
      finish();
    } else {
      dropdown.classList.add('is-closing');
      closeTimer = window.setTimeout(finish, 130);
    }
    if (optionsArg.restoreFocus) button.focus();
  };

  button.addEventListener('click', (event) => {
    event.stopPropagation();
    if (button.getAttribute('aria-expanded') === 'true') {
      closeMenu({ restoreFocus: false });
    } else {
      openMenu();
    }
  });

  container.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu({ restoreFocus: true });
    } else if (event.key === 'Tab') {
      closeMenu({ immediate: true });
    }
  });

  document.addEventListener('click', (event) => {
    if (!container.contains(event.target as Node)) {
      closeMenu({ immediate: true });
    }
  });

  return container;
};

export const injectLanguageSwitcher = (): void => {
  const simpleModeContainer = document.getElementById(
    'simple-mode-lang-switcher'
  );
  if (simpleModeContainer) {
    const switcher = createLanguageSwitcher();
    simpleModeContainer.appendChild(switcher);
    return;
  }

  const followUsColumn = document.getElementById('footer-social-column');

  if (followUsColumn) {
    const socialIconsContainer = followUsColumn.querySelector('.space-x-4');

    if (socialIconsContainer) {
      const wrapper = document.createElement('div');
      wrapper.className = 'inline-flex flex-col gap-4';

      socialIconsContainer.parentNode?.insertBefore(
        wrapper,
        socialIconsContainer
      );

      wrapper.appendChild(socialIconsContainer);
      const switcher = createLanguageSwitcher();

      switcher.className = 'language-switcher language-switcher-footer';

      const button = switcher.querySelector('button');
      if (button) {
        button.className = 'language-switcher-button is-footer';
      }

      const dropdown = switcher.querySelector(
        'div[role="menu"]'
      ) as HTMLElement | null;
      if (dropdown) {
        dropdown.classList.add('is-footer');
      }

      wrapper.appendChild(switcher);
    } else {
      const switcherContainer = document.createElement('div');
      switcherContainer.className = 'mt-4 w-full';
      const switcher = createLanguageSwitcher();
      switcherContainer.appendChild(switcher);
      followUsColumn.appendChild(switcherContainer);
    }
  }
};
