/** star-catalog.js - load the trimmed HYG set into typed arrays and precess it on demand. */

import { precessionMatrixJ2000ToDate, properMotionJ2000, raDecToVector, vectorToRaDec } from './precession.js';

/**
 * @typedef {Object} StarCatalog
 * @property {number} n
 * @property {Int32Array} hip
 * @property {Float64Array} ra J2000 right ascension, degrees
 * @property {Float64Array} dec J2000 declination, degrees
 * @property {Float32Array} pmra mas/yr, carrying cos(dec)
 * @property {Float32Array} pmdec mas/yr
 * @property {Float32Array} mag
 * @property {Float32Array} ci B-V; NaN where the catalogue has none
 * @property {Object} proper index to proper name
 * @property {Object} bayer index to Bayer or Flamsteed designation
 * @property {Map<number, number>} byHip Hipparcos number to index
 */

/** @returns {Promise<StarCatalog>} */
export async function loadCatalog(url = 'data/sky/stars.json') {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('star catalogue request failed: ' + resp.status);
  return buildCatalog(await resp.json());
}

/**
 * The parsed catalogue file as typed arrays, shared with the command line so units cannot drift.
 *
 * @param {Object} raw the parsed contents of stars.json
 * @returns {StarCatalog}
 */
export function buildCatalog(raw) {
  const n = raw.n;
  const cat = {
    n,
    epoch: raw.epoch,
    magLimit: raw.magLimit,
    source: raw.source,
    hip: Int32Array.from(raw.hip),
    ra: Float64Array.from(raw.ra),
    dec: Float64Array.from(raw.dec),
    pmra: Float32Array.from(raw.pmra),
    pmdec: Float32Array.from(raw.pmdec),
    mag: Float32Array.from(raw.mag),
    ci: Float32Array.from(raw.ci.map((v) => (v == null ? NaN : v))),
    proper: raw.proper || {},
    bayer: raw.bayer || {},
    byHip: new Map(),
  };
  for (let i = 0; i < n; i++) {
    if (cat.hip[i]) cat.byHip.set(cat.hip[i], i);
  }
  return cat;
}

/**
 * Positions of the whole catalogue on the mean equator of a year, with the rotation inlined: a
 * slider drag calls this at every step.
 *
 * @param {StarCatalog} cat
 * @param {number} year
 * @param {Float64Array} [out] reused buffer of 2n entries, right ascension then declination
 * @returns {Float64Array} degrees, interleaved
 */
export function positionsForYear(cat, year, out) {
  const n = cat.n;
  const dst = out && out.length === 2 * n ? out : new Float64Array(2 * n);
  const m = precessionMatrixJ2000ToDate(year);
  const dt = year - 2000;
  const MAS_TO_RAD = Math.PI / (180 * 3600 * 1000);
  const DEG = Math.PI / 180;
  const RAD = 180 / Math.PI;

  for (let i = 0; i < n; i++) {
    const a = cat.ra[i] * DEG;
    const d = cat.dec[i] * DEG;
    const sa = Math.sin(a);
    const ca = Math.cos(a);
    const sd = Math.sin(d);
    const cd = Math.cos(d);

    const mra = cat.pmra[i] * MAS_TO_RAD * dt;
    const mdec = cat.pmdec[i] * MAS_TO_RAD * dt;

    // Proper motion in the J2000 frame, along the east and north unit vectors at the star.
    let x = cd * ca + -sa * mra + -sd * ca * mdec;
    let y = cd * sa + ca * mra + -sd * sa * mdec;
    let z = sd + cd * mdec;
    const inv = 1 / Math.hypot(x, y, z);
    x *= inv;
    y *= inv;
    z *= inv;

    const px = m[0] * x + m[1] * y + m[2] * z;
    const py = m[3] * x + m[4] * y + m[5] * z;
    const pz = m[6] * x + m[7] * y + m[8] * z;

    let ra = Math.atan2(py, px) * RAD;
    if (ra < 0) ra += 360;
    dst[2 * i] = ra;
    dst[2 * i + 1] = Math.asin(pz) * RAD;
  }
  return dst;
}

/**
 * The catalogue at a year, computed once for all the layers. Make one per application; the
 * buffer is reused.
 *
 * @param {StarCatalog} catalog
 * @returns {function(number): Float64Array}
 */
export function skyOfDate(catalog) {
  let year = null;
  let buffer = null;
  return (wanted) => {
    if (wanted !== year || !buffer) {
      buffer = positionsForYear(catalog, wanted, buffer);
      year = wanted;
    }
    return buffer;
  };
}

/** One star's position for a year, for readouts and control point candidates. */
export function starPosition(cat, i, year) {
  const moved = properMotionJ2000(cat.ra[i], cat.dec[i], cat.pmra[i], cat.pmdec[i], year);
  const m = precessionMatrixJ2000ToDate(year);
  const v = raDecToVector(moved.ra, moved.dec);
  return vectorToRaDec([
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ]);
}
