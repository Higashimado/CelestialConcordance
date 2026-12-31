/** chart-library.js - the charts this site can open on its own. */

// A chart the reader supplies has the same shape, assembled at run time; nothing downstream may
// tell the two apart.
const LIBRARY_URL = 'data/charts/library.json';

let cached = null;

/**
 * Fetch the catalogue once and hold it.
 * @returns {Promise<{schema: number, charts: Object[]}>}
 */
export async function loadLibrary(url = LIBRARY_URL) {
  if (cached) return cached;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('chart library request failed: ' + resp.status);
  const library = await resp.json();
  if (!Array.isArray(library.charts)) throw new Error('the chart library holds no charts');
  cached = library;
  return library;
}

/** One entry by id, or undefined. Ids are what a saved control point file names. */
export function chartEntry(library, id) {
  return library.charts.find((c) => c.id === id);
}

/** The first row of the catalogue, so that its order alone decides which chart opens. */
export function defaultEntry(library) {
  return library.charts[0];
}
