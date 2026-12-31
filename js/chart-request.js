/** chart-request.js - the address grammar both pages share: which chart, and which year. */

import { withinPrecessionRange } from './precession.js';

// Change chart by reloading: everything downstream of a chart is built at boot, and only part of
// it can be reassigned in place.

// An ad hoc chart's id becomes a filename on the local server and a key in the snapshot ring, so
// two addresses must not collide and neither may carry a dot or a slash.
const ID_MAX = 40;

/**
 * The year the address asks for, or null. A year outside what the precession model answers for
 * is null too: never clamp it. Never route it through Date.
 */
export function viewYear(search = location.search) {
  const raw = new URLSearchParams(search).get('year');
  if (raw === null) return null;
  const year = Math.round(Number(raw));
  return withinPrecessionRange(year) ? year : null;
}

/** What the address is asking for, with nothing decided about whether it can be had. */
export function chartRequest(search = location.search) {
  const params = new URLSearchParams(search);
  if (params.get('chart') === 'local') return { kind: 'local' };
  const id = params.get('chart');
  if (id) return { kind: 'library', id };
  const src = params.get('src');
  if (src) return { kind: 'address', url: src, mode: params.get('kind') };
  return { kind: 'default' };
}

/**
 * The address that opens this chart, which is what a source control navigates to and what
 * the switch between the two pages carries across.
 *
 * @param {Object} request as chartRequest returns it
 * @param {{year?: number, place?: Object<string, string|undefined>}} [o] a year to carry, omitted
 *        when it is not finite, and how the map stands, as js/permalink.js gives it
 */
export function chartHref(request, o) {
  const p = new URLSearchParams();
  if (request.kind === 'local') p.set('chart', 'local');
  else if (request.kind === 'library') p.set('chart', request.id);
  else if (request.kind === 'address') {
    p.set('src', request.url);
    if (request.mode) p.set('kind', request.mode);
  }
  if (Number.isFinite(o?.year)) p.set('year', String(Math.round(o.year)));
  for (const [key, value] of Object.entries(o?.place ?? {})) if (value) p.set(key, value);

  // A comma is allowed to stand as it is, and an address is easier to read with it.
  return '?' + p.toString().replaceAll('%2C', ',');
}

/** A catalogue row for an address nobody wrote down, its kind sniffed from the address. */
export function entryForAddress(url, mode) {
  const kind = mode === 'iiif' || mode === 'image' ? mode : looksLikeIiif(url) ? 'iiif' : 'image';
  const entry = {
    id: idForAddress(url),
    kind,
    title: { 'zh-Hans': shortName(url), en: shortName(url) },
    models: ['gaitu', 'warp'],
  };
  if (kind === 'iiif') entry.service = url.replace(/\/info\.json$/, '');
  else entry.url = url;
  return entry;
}

/** A catalogue row for the file parked in the browser. */
export function entryForFile(file, objectUrl) {
  return {
    id: 'local',
    kind: 'image',
    title: { 'zh-Hans': file.name, en: file.name },
    url: objectUrl,
    models: ['gaitu', 'warp'],
  };
}

function looksLikeIiif(url) {
  return /\/info\.json$/.test(url) || /\/iiif\//.test(url);
}

/**
 * A stable name for an address: the checksum of the whole string keeps two addresses from
 * sharing control points, and the prefix lets a reader tell the files apart.
 */
export function idForAddress(url) {
  let hash = 2166136261;
  for (let i = 0; i < url.length; i++) {
    hash ^= url.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const stamp = (hash >>> 0).toString(16).padStart(8, '0');
  const prefix = shortName(url)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, ID_MAX - 10)

    // Trim again: the slice can end on a separator, which would double it at the join.
    .replace(/-+$/, '');
  return prefix ? `${prefix}-${stamp}` : `url-${stamp}`;
}

/** Enough of an address to recognise it, which is the last part that says anything. */
export function shortName(url) {
  try {
    const parsed = new URL(url, 'https://example.org');
    const parts = parsed.pathname.split('/').filter(Boolean);
    return decodeURIComponent(parts[parts.length - 1] || parsed.hostname);
  } catch {
    return url.slice(0, 40);
  }
}
