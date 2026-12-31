/** page-modes.js - the switch between the two pages, and the state it carries across. */

// Both pages use this, so neither can drop a parameter the other keeps. The address carries what
// belongs to the chart; sky culture and locale travel in localStorage.
import { chartHref } from './chart-request.js';
import { getLocale, subscribe as onLocale } from './i18n.js';

// The base element's address is fixed at parse time, so these survive the language switcher
// rewriting the address. Take the language from the locale in force, never from the path, which
// another subscriber may not have rewritten yet.
function pageHref(page, locale) {
  return (page === 'studio' ? 'studio/' : '') + locale + '/';
}

/**
 * Wire every link that switches between the pages.
 *
 * @param {Object} o
 * @param {string} o.page which of PAGES this is
 * @param {Object} o.request the chart in force, as chartRequest returns it
 * @param {function(): number} o.year the year on screen, read when a link is about to be used
 * @param {function(): Object} o.place how the map stands, read at the same time
 */
export function wireModes(o) {
  const host = document;

  const refresh = () => {
    const year = o.year();
    for (const link of host.querySelectorAll('.mode-link')) {
      const page = link.dataset.page;
      link.href = pageHref(page, getLocale()) + chartHref(o.request, { year, place: o.place() });

      // Remove the attribute: aria-current has no false value that reads as absent.
      if (page === o.page) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  };

  refresh();

  // Refresh just before an activation, not on every frame of a year drag. Hover and focus cover
  // the status bar and the context menu, which fire no pointerdown.
  for (const link of host.querySelectorAll('.mode-link')) {
    for (const type of ['pointerenter', 'pointerdown', 'focus']) link.addEventListener(type, refresh);
  }

  // A change of language moves the pages these links point at, with no pointer involved.
  onLocale(refresh);
}
