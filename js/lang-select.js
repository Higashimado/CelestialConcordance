/** lang-select.js - the language switcher, and the address it leaves behind. */

// Both pages use this, so the two switchers cannot disagree.
import * as I18n from './i18n.js';
import { localeHref } from './i18n.js';

// Endonyms: each language names itself in its own script.
const LANG_NAMES = {
  'zh-Hans': '简体中文',
  'zh-Hant': '繁體中文',
  en: 'English',
  fr: 'Français',
  es: 'Español',
  it: 'Italiano',
  ja: '日本語',
};

/**
 * Wire the language switcher, if this page has one.
 *
 * @param {function(string): string} [shellHref] the address this page has in a given
 *        locale. The default is this same page under the matching language shell.
 */
export function wireLangSelect(shellHref = localeHref) {
  const select = document.getElementById('lang-select');
  if (!select) return;

  const fill = () => {
    const current = I18n.getLocale();
    select.replaceChildren();
    for (const locale of I18n.SUPPORTED) {
      const option = document.createElement('option');
      option.value = locale;
      option.lang = locale;
      option.textContent = LANG_NAMES[locale] || locale;
      option.selected = locale === current;
      select.append(option);
    }
  };

  fill();
  select.addEventListener('change', () => I18n.setLocale(select.value));
  I18n.subscribe((locale) => {
    // setLocale has run applyDOM; only the list's selected row is not keyed.
    fill();

    // Stamp the new language's shell into the address: a path segment outranks the stored choice,
    // so a reload or a shared link would otherwise come back in the old language.
    if (shellHref) history.replaceState(null, '', shellHref(locale));
  });
}
