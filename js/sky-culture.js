/** sky-culture.js - which sky is being read: the Song asterisms or the western constellations. */

// A reader's preference with a default the chart sets. It does not change the registration, so it
// lives in localStorage and never in the control point document. Each page builds its own control.
const KEY = 'cc.culture';
export const CULTURES = ['song', 'iau'];
const DEFAULT = 'song';

let culture = DEFAULT;
const listeners = [];

/** @returns {'song'|'iau'} */
export function getCulture() {
  return culture;
}

export function setCulture(next) {
  if (!CULTURES.includes(next) || next === culture) return;
  culture = next;
  try {
    localStorage.setItem(KEY, culture);
  } catch {
    // A private window refuses to store; the preference is then not kept.
  }
  for (const fn of listeners) fn(culture);
}

export function subscribe(fn) {
  listeners.push(fn);
  return () => {
    const i = listeners.indexOf(fn);
    if (i >= 0) listeners.splice(i, 1);
  };
}

/** The culture to write in an address, or nothing when it is the chart's own. */
export const cultureAsked = (declared) => (culture === (declared ?? DEFAULT) ? undefined : culture);

/**
 * Read the stored preference, once at boot before anything draws. The order is: the culture the
 * address asks for (for this visit, never stored), the reader's choice, the chart's own.
 *
 * @param {string} [declared] the culture the catalogue row names
 * @param {string|null} [asked] the culture the address names
 */
export function initCulture(declared, asked) {
  if (CULTURES.includes(declared)) culture = declared;
  try {
    const stored = localStorage.getItem(KEY);
    if (CULTURES.includes(stored)) culture = stored;
  } catch {
    // Same as above: unreadable storage is the default, not an error.
  }
  if (CULTURES.includes(asked)) culture = asked;
  return culture;
}
