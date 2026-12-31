/** i18n.js - UI string translation, the single language ladder, and the glossary namespace. */

// In the order the switcher lists them, which is the order of data/i18n/manifest.json.
const SUPPORTED = ['zh-Hans', 'zh-Hant', 'en', 'fr', 'es', 'it', 'ja'];

// Backs any key the active locale lacks. English, never Chinese: a missing key must not leak
// Han script into a non-Han reading.
const FALLBACK = 'en';

// The locale belongs to the reader, so it lives in localStorage.
const STORE_KEY = 'cc.locale';

let _locale = FALLBACK;
let _dict = {};
let _fallbackDict = {};
const _subs = [];
let _ready = false;

// ---- Interpolation ----

// Substitute through a callback: in a replacement string, a dollar sequence inside a value would
// splice surrounding text back in.
function _interp(str, params) {
  if (!params) return str;
  return str.replace(/\{(\w+)\}/g, (m, k) => (k in params ? params[k] : m));
}

// ---- Lookup ----

export function t(key, params) {
  const str = _dict[key] ?? _fallbackDict[key];
  return str == null ? key : _interp(str, params);
}

// The English form of a key whatever the active locale is, for a western catalogue designation
// that keeps its western form on any page.
export function ten(key, params) {
  const str = _fallbackDict[key] ?? _dict[key];
  return str == null ? key : _interp(str, params);
}

// Short term definitions, one namespace for all panels. Returns '' for an unknown slug, unlike
// t(), which echoes the key.
export function gloss(slug, params) {
  const str = _dict['glossary.' + slug] ?? _fallbackDict['glossary.' + slug];
  return str == null ? '' : _interp(str, params);
}

// gloss() as an escaped data-gloss attribute, or ''. The leading space lets a call site
// concatenate it into an open tag.
export function glossAttr(slug, params) {
  const str = gloss(slug, params);
  return str ? ' data-gloss="' + str.replace(/"/g, '&quot;') + '"' : '';
}

// ---- Loading ----

async function _loadDict(locale) {
  const resp = await fetch('data/i18n/' + locale + '/ui.json');
  if (!resp.ok) throw new Error('i18n load failed: ' + locale);
  return resp.json();
}

export async function init(locale) {
  _locale = SUPPORTED.includes(locale) ? locale : FALLBACK;
  try {
    // Both dictionaries in one round trip: the fallback is needed on the first render.
    if (_locale === FALLBACK) {
      _dict = _fallbackDict = await _loadDict(FALLBACK);
    } else {
      [_dict, _fallbackDict] = await Promise.all([_loadDict(_locale), _loadDict(FALLBACK)]);
    }
  } catch (e) {
    console.warn('[i18n] init failed, falling back to keys', e);
    _dict = {};
    _fallbackDict = {};
  }
  _ready = true;
}

export async function setLocale(locale) {
  if (!SUPPORTED.includes(locale)) return;

  // Store before the dictionary resolves and even when nothing changes: every call here is the
  // reader's stated choice.
  try {
    localStorage.setItem(STORE_KEY, locale);
  } catch {
    // Site data blocked. The switcher still works; it just forgets between visits.
  }
  if (locale === _locale && _ready) return;
  _locale = locale;
  try {
    const dict = await _loadDict(locale);

    // Two choices made quickly can be answered in either order, and the last one made stands.
    if (_locale !== locale) return;
    _dict = dict;
    if (_locale === FALLBACK) {
      _fallbackDict = _dict;
    } else if (!Object.keys(_fallbackDict).length) {
      _fallbackDict = await _loadDict(FALLBACK);
    }
  } catch (e) {
    console.warn('[i18n] setLocale failed for', locale, e);
  }
  applyDOM();
  for (const fn of _subs) {
    try {
      fn(_locale);
    } catch (e) {
      console.error(e);
    }
  }
}

export function getLocale() {
  return _locale;
}

/** Whether a language is written in Han characters, and so reads a Chinese name as it stands. */
export function isHan(locale = _locale) {
  return locale.startsWith('zh') || locale === 'ja';
}

export function subscribe(fn) {
  _subs.push(fn);
}

// ---- DOM binding ----

// Stamp the full tag, script subtag included: a bare 'zh' loses the Han glyph variants.
function _stampLang() {
  document.documentElement.lang = _locale;
  document.body.dataset.lang = _locale;
  _askForFace();
}

// The faces for Han as written in Hong Kong and Japan, fetched only when the language needs one.
const FACES = { 'zh-Hant': 'Noto+Serif+HK', ja: 'Noto+Serif+JP' };

function _askForFace() {
  const face = FACES[_locale];
  if (!face || document.head.querySelector(`link[data-face='${face}']`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.dataset.face = face;
  link.href = `https://fonts.googleapis.com/css2?family=${face}:wght@400;600&display=swap`;
  document.head.append(link);
}

// Each page names its own title key on the root element.
function _stampDocumentName() {
  const key = document.documentElement.dataset.titleKey || 'site.title';
  const title = t(key);
  const latin = t('site.name');
  document.title = title === latin ? title : title + ' ' + latin;
  const meta = document.head.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute('content', t('site.tagline'));
}

export function applyDOM() {
  _stampLang();
  _stampDocumentName();
  for (const el of document.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n);
  }
  for (const el of document.querySelectorAll('[data-i18n-aria]')) {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  }
  for (const el of document.querySelectorAll('[data-i18n-placeholder]')) {
    el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder));
  }

  // data-i18n-tip becomes data-tip, the compact chip of the one tooltip. Never a native title.
  for (const el of document.querySelectorAll('[data-i18n-tip]')) {
    el.setAttribute('data-tip', t(el.dataset.i18nTip));
  }

  // data-i18n-gloss becomes data-gloss, the reading card of the same tooltip.
  for (const el of document.querySelectorAll('[data-i18n-gloss]')) {
    const text = gloss(el.dataset.i18nGloss);

    // Remove it for an unknown slug: an empty data-gloss still matches the selector that puts a
    // help cursor on a term.
    if (text) el.setAttribute('data-gloss', text);
    else el.removeAttribute('data-gloss');
  }
  for (const el of document.querySelectorAll('[data-i18n-href]')) {
    el.setAttribute('href', el.dataset.i18nHref.replace('{lang}', _locale));
  }
}

// ---- The One Locale Ladder ----

// pick() resolves a data block carrying its own renderings (a xingguan name, a star name, a
// source title). Call sites must not write their own ladder.
const CHAIN = {
  'zh-Hans': ['zh-Hans', 'zh-Hant', 'en'],
  'zh-Hant': ['zh-Hant', 'zh-Hans', 'en'],
  en: ['en'],
  fr: ['fr', 'en'],
  es: ['es', 'en'],
  it: ['it', 'en'],
  ja: ['ja', 'zh-Hant', 'zh-Hans', 'en'],
};

/**
 * Resolve one string out of a locale-keyed data block.
 * @param {Object} map BCP-47-keyed block; may also carry a `rom` romanization.
 * @param {string} [lang] active locale by default.
 * @param {{rom?: boolean, zh?: boolean}} [opts] rom falls through to romanization; zh lets a
 *        western locale reach Han script last, for a name or a title, never for prose
 * @returns {string} '' when the block offers nothing.
 */
export function pick(map, lang, opts) {
  if (!map) return '';
  const o = opts || {};
  for (const k of CHAIN[lang || _locale] || CHAIN.en) {
    if (map[k]) return map[k];
  }
  if (o.rom && map.rom) return map.rom;
  if (o.zh) {
    for (const k of ['zh-Hant', 'zh-Hans']) {
      if (map[k]) return map[k];
    }
  }
  return '';
}

// ---- Negotiation ----

function _resolveTag(tag) {
  const raw = String(tag || '').trim();
  if (!raw) return '';
  if (SUPPORTED.includes(raw)) return raw;
  const low = raw.toLowerCase();

  // A browser often reports a region without a script. A script that is named outranks it.
  if (low === 'zh' || low.startsWith('zh-')) {
    if (low.includes('hans')) return 'zh-Hans';
    return low.includes('hant') || /-(tw|hk|mo)\b/.test(low) ? 'zh-Hant' : 'zh-Hans';
  }
  const base = low.split('-')[0];
  return SUPPORTED.find((l) => l.toLowerCase().split('-')[0] === base && !l.startsWith('zh')) || '';
}

// detectLocale reads this path segment and localeHref writes it: keep one grammar for both.
const LOCALE_SEG = new RegExp(`/(${[...SUPPORTED, 'zh-CN', 'zh-TW', 'zh-HK', 'zh'].join('|')})/?$`);

/** The locale this page is being served under, or '' when the address does not say. */
export function pathLocale(pathname = location.pathname) {
  const seg = pathname.replace(/\/index\.html$/, '').match(LOCALE_SEG);
  return seg ? _resolveTag(seg[1]) : '';
}

/**
 * This same page in another language. A language segment already on the path comes off first.
 */
export function localeHref(locale, url = location.href) {
  const u = new URL(url, location.href);
  let path = u.pathname.replace(/\/index\.html$/, '').replace(LOCALE_SEG, '');
  if (!path.endsWith('/')) path += '/';
  return path + locale + '/' + u.search + u.hash;
}

export function detectLocale() {
  // A language in the path wins, so a shared link cold-opens in the language it names.
  const pathLang = pathLocale();
  if (pathLang) return pathLang;
  const urlLang = _resolveTag(new URLSearchParams(location.search).get('lang'));
  if (urlLang) return urlLang;

  // The reader's stored choice outranks the browser's language, but not an address naming one.
  try {
    const stored = _resolveTag(localStorage.getItem(STORE_KEY));
    if (stored) return stored;
  } catch {
    // Site data blocked. Fall through to the browser's own preferences.
  }
  const prefs = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const tag of prefs) {
    const hit = _resolveTag(tag);
    if (hit) return hit;
  }
  return FALLBACK;
}

export { SUPPORTED, FALLBACK };
