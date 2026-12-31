/** registration.js - lay the modern sky on a chart by its control points, where it has any. */

import { compareWarps, scoreModel } from './fit/warp.js';
import { pixelToSky, skyToPixel } from './fit/model.js';

// A sheet printed for this year carries a modern grid, and is laid by it to a fraction of a pixel.
const MODERN = 2000;

// How many answers are kept: well over a year of the whole sky, bounded so that dragging the
// years cannot fill memory.
const KEPT = 40000;

/** Each transformation by the last part of its keys in the dictionary. */
export const TRANSFORM_SLUGS = {
  helmert: 'helmert',
  polynomial1: 'poly1',
  polynomial2: 'poly2',
  polynomial3: 'poly3',
  thinPlateSpline: 'tps',
};

/** The control points a catalogue row names, or null when this copy of the site has none. */
export async function readPoints(entry) {
  if (!entry.example || entry.epoch === MODERN) return null;
  try {
    const resp = await fetch(entry.example);
    return resp.ok ? await resp.json() : null;
  } catch {
    return null;
  }
}

/** The same function, answering at once for a place it has been asked about before. */
function remembered(fn) {
  const known = new Map();
  return (ra, dec) => {
    const last = known.get(ra);
    if (last && last[0] === dec) return last[1];
    const out = fn(ra, dec);
    if (known.size > KEPT) known.clear();
    known.set(ra, [dec, out]);
    return out;
  };
}

/**
 * A function of the plane, interpolated between whole degrees with the corners cached: a spline
 * through hundreds of points is too slow to ask about the whole sky at every step of a drag.
 */
function betweenDegrees(fn) {
  const corners = new Map();
  const corner = (i, j) => {
    const key = i * 4096 + j;
    let at = corners.get(key);
    if (at === undefined) {
      at = fn([i, j]);
      corners.set(key, at);
    }
    return at;
  };
  return ([x, y]) => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [a, b, c, d] = [corner(i, j), corner(i + 1, j), corner(i, j + 1), corner(i + 1, j + 1)];
    if (!a || !b || !c || !d) return null;
    const [u, v] = [x - i, y - j];
    return [0, 1].map((k) => (a[k] * (1 - u) + b[k] * u) * (1 - v) + (c[k] * (1 - u) + d[k] * u) * v);
  };
}

/**
 * @typedef {Object} Registration
 * @property {function(number, number): (number[]|null)} forward of-date sky to image pixels
 * @property {function(number, number): (number[]|null)} passing the same to within a few pixels,
 *           for a year the points were not matched to, when no star stands on its engraving
 * @property {function(number, number): (number[]|null)} inverse image pixels to of-date sky
 * @property {string} type which transformation it is, from WARP_TYPES
 * @property {number} count how many control points it stands on
 * @property {number} epoch the year whose sky the points were matched to
 */

/**
 * The transformation with the least held-out error. A spline interpolates its points, so never
 * rank by in-sample residual.
 *
 * @param {Object[]} gcps
 * @param {Object} o
 * @param {Object} o.catalog
 * @param {Object} o.plane the chart's own, from geoPlaneFor
 * @param {Object} o.params where the chart is laid without the points
 * @param {number} o.epoch the year of the sky the points are matched to
 * @returns {Registration|null} null when nothing beats the placement the chart already has
 */
export function registrationFrom(gcps, { catalog, plane, params, epoch }) {
  const { points, rows } = compareWarps(gcps, catalog, { epoch, plane, chirality: params.chirality, distort: false });
  if (!points.length) return null;
  const placed = scoreModel(points, {
    skyToImage: (ra, dec) => skyToPixel(ra, dec, params, plane),
    imageToSky: (x, y) => pixelToSky(x, y, params, plane),
  });
  const best = rows
    .filter((row) => row.available && row.loo)
    .reduce((a, b) => (a && a.loo.rmsPx <= b.loo.rmsPx ? a : b), null);
  if (!best || (placed.available && placed.rmsPx <= best.loo.rmsPx)) return null;

  const { transformer } = best;
  const finite = (p) => (p && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? p : null);
  const toPlane = (ra, dec) => finite(plane.fromSky(ra, dec, params.epoch));
  const toImage = (at) => finite(transformer.transformToResource(at));
  const nearly = betweenDegrees(toImage);
  return {
    type: best.type,
    count: points.length,
    arcmin: best.loo.rmsArcmin,
    epoch,
    forward: remembered((ra, dec) => {
      const at = toPlane(ra, dec);
      return at && toImage(at);
    }),
    passing: (ra, dec) => {
      const at = toPlane(ra, dec);
      return at && nearly(at);
    },
    inverse: (x, y) => {
      const at = finite(transformer.transformToGeo([x, y]));
      return at && finite(plane.toSky(at[0], at[1], params.epoch));
    },
  };
}
