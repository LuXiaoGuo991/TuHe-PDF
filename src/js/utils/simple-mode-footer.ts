import { createLanguageSwitcher } from '../i18n/language-switcher.js';

// 精简模式下的工具页收尾逻辑。
//
// 这里曾按英文标题字面量（'How It Works' / 'Related PDF Tools' / 'Frequently
// Asked Questions'）匹配并 display:none 掉整个 section。该脚本在 i18n 翻译之前
// 执行，命中源码里的英文字面量，于是英文页被隐藏、中文页（标题已被翻译为
// 「使用方法」等）保留，造成同站中英页面信息量不一致、英文侧内链减少。
// 现已移除隐藏逻辑：中英页面显示相同区块。若将来确实需要按部署形态隐藏区块，
// 请给 section 加稳定的 data-* 标记（如 data-section="how-it-works"），
// 不要再用自然语言标题匹配。
//
// 目前仅保留精简页脚（src/partials/footer-simple.html）里的语言切换器挂载。
if (__SIMPLE_MODE__) {
  const langContainer = document.getElementById('simple-mode-lang-switcher');
  if (langContainer) {
    const switcher = createLanguageSwitcher();
    const dropdown = switcher.querySelector('div[role="menu"]');
    if (dropdown) {
      dropdown.classList.remove('mt-2');
      dropdown.classList.add('bottom-full', 'mb-2');
    }
    langContainer.appendChild(switcher);
  }
}
