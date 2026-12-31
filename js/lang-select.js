/** lang-select.js - the language switcher, and the address it leaves behind. */

// Both pages use this, so the two switchers cannot disagree.
import { wireDrop } from './desk.js';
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
  const button = document.getElementById('lang-pick');
  const menu = document.getElementById('lang-menu');
  if (!button || !menu) return;
  const show = wireDrop(button, menu);

  const fill = () => {
    const current = I18n.getLocale();
    menu.replaceChildren(
      ...I18n.SUPPORTED.map((locale) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.lang = locale;
        row.textContent = LANG_NAMES[locale] || locale;
        row.classList.toggle('is-current', locale === current);
        row.setAttribute('aria-pressed', String(locale === current));
        row.addEventListener('click', () => {
          show(false);
          button.focus({ preventScroll: true });
          I18n.setLocale(locale);
        });
        return row;
      })
    );
  };

  fill();
  I18n.subscribe((locale) => {
    // setLocale has run applyDOM; only the list's current row is not keyed.
    fill();

    // Stamp the new language's shell into the address: a path segment outranks the stored choice,
    // so a reload or a shared link would otherwise come back in the old language.
    if (shellHref) history.replaceState(null, '', shellHref(locale));
  });
}
