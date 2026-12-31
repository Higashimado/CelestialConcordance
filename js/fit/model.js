/** model.js - a chart's plane laid on its pixels, and the gaitu model that is its polar case. */

import { equatorialOfDate, precessionMatrixJ2000ToDate } from '../precession.js';
import { ECLIPTIC, fromFrame, toFrame } from '../sky-frame.js';

const DEG = Math.PI / 180;

// The radial polynomial belongs to this law alone; its plane is computed inline below.
const AZIMUTHAL = 'azimuthalEquidistant';
const RAD = 180 / Math.PI;

/**
 * @typedef {Object} GaituParams
 * @property {number} cx centre of the three circles, image pixels
 * @property {number} cy
 * @property {number} s pixels per degree of polar distance at the linear term
 * @property {number} phi0 longitude at the chart's lower vertical, degrees, in its own frame
 * @property {string} [frame] the pole drawn about, from js/sky-frame.js; absent is equatorial
 * @property {number} a1 first radial correction coefficient, dimensionless
 * @property {number} a2 second radial correction coefficient, dimensionless
 * @property {number} chirality +1 globe-view (right ascension counter-clockwise on the image),
 *           -1 sky-view (clockwise, the sky seen from the ground)
 * @property {number} epoch the Julian year whose sky the engraving records
 */

/** The parameter names the solver varies, in the order it packs them into a vector. */
export const FREE_PARAMS = ['cx', 'cy', 's', 'phi0', 'a1', 'a2'];

/** A pure azimuthal equidistant chart: no correction terms. This is the null hypothesis. */
export function isEquidistant(p, tol = 1e-9) {
  return Math.abs(p.a1) < tol && Math.abs(p.a2) < tol;
}

/**
 * Radius on the stone: r = s pd (1 + a1 u + a2 u^2), u = pd / 90, which keeps a1 and a2 of
 * order one for the solver.
 */
export function radiusForPolarDistance(polarDistanceDeg, p) {
  const u = polarDistanceDeg / 90;
  return p.s * polarDistanceDeg * (1 + p.a1 * u + p.a2 * u * u);
}

/**
 * Move a parameter set onto the physical branch: (s, phi0) and (-s, phi0 + 180) describe the
 * same chart. Keep s positive and wrap phi0 to [0, 360).
 */
export function canonicalise(p) {
  const flip = p.s < 0;
  const s = flip ? -p.s : p.s;

  // Wrap the azimuth whether or not the scale flipped.
  const phi0 = (((p.phi0 + (flip ? 180 : 0)) % 360) + 360) % 360;
  if (!flip && phi0 === p.phi0) return p;
  return { ...p, s, phi0 };
}

/**
 * Pixels per degree of polar distance, the derivative of the radial law. Divide radial
 * residuals by this and tangential ones by tangentialScale: they differ.
 */
export function radialScale(polarDistanceDeg, p) {
  const u = polarDistanceDeg / 90;
  return p.s * (1 + 2 * p.a1 * u + 3 * p.a2 * u * u);
}

/**
 * Pixels per degree of great circle arc across the radius, at a polar distance.
 * Undefined at the pole, where a degree of arc in this direction covers no ground.
 */
export function tangentialScale(polarDistanceDeg, p) {
  const s = Math.sin(polarDistanceDeg * DEG);
  if (Math.abs(s) < 1e-9) return null;
  return (radiusForPolarDistance(polarDistanceDeg, p) * DEG) / s;
}

/**
 * Invert the radial law by Newton's method.
 * Returns null when no polar distance in [0, 180] produces this radius, which happens
 * for a click outside the outer circle or for a badly conditioned parameter set.
 */
export function polarDistanceForRadius(radiusPx, p) {
  if (!(radiusPx >= 0)) return null;
  if (radiusPx === 0) return 0;
  let x = radiusPx / p.s;
  for (let i = 0; i < 40; i++) {
    const f = radiusForPolarDistance(x, p) - radiusPx;
    const d = radialScale(x, p);
    if (!isFinite(d) || Math.abs(d) < 1e-12) return null;
    const step = f / d;
    x -= step;
    if (Math.abs(step) < 1e-10) break;
  }
  return x >= 0 && x <= 180 ? x : null;
}

/**
 * A chart plane point in degrees put on the paper: turn by phi0, scale by s, reflect by the
 * chirality, shift to the centre. js/fit/plate.js inverts this and MUST reflect the same way.
 */
export function planeToPixel(q, p) {
  const c = Math.cos(p.phi0 * DEG);
  const n = Math.sin(p.phi0 * DEG);
  return [p.cx + p.s * (q[0] * c + q[1] * n), p.cy + p.chirality * p.s * (q[0] * n - q[1] * c)];
}

/**
 * Sky coordinates of the chart's own epoch to image pixels. The azimuth zero is the lower
 * vertical, matching proj4's polar azimuthal equidistant.
 * Another law's plane takes the same cx, cy, s, phi0 and chirality; a1 and a2 do not apply.
 *
 * @param {number} raDeg right ascension on the mean equator of p.epoch
 * @param {number} decDeg declination on the same equator
 * @param {GaituParams} p
 * @param {Object} [plane] from geoPlaneFor, when not the polar one
 * @returns {number[]|null} image pixels, y down; null for a point the chart cannot place
 */
export function skyToPixel(raDeg, decDeg, p, plane) {
  if (plane && plane.law !== AZIMUTHAL) {
    const q = plane.fromSky(raDeg, decDeg, p.epoch);
    return q && Number.isFinite(q[0]) && Number.isFinite(q[1]) ? planeToPixel(q, p) : null;
  }
  let lon = raDeg;
  let lat = decDeg;

  // Branch to keep the equatorial path allocation-free: the star layer runs it often.
  if (p.frame === ECLIPTIC) {
    const f = toFrame(raDeg, decDeg, p.epoch, ECLIPTIC);
    lon = f[0];
    lat = f[1];
  }
  const pd = 90 - lat;
  if (pd < 0 || pd > 180) return null;
  const r = radiusForPolarDistance(pd, p);
  const psi = (lon - p.phi0) * DEG;
  return [p.cx + r * Math.sin(psi), p.cy + p.chirality * r * Math.cos(psi)];
}

/** The sine and cosine of each of these angles, given in degrees. */
function sinesOf(degrees) {
  return { sin: degrees.map((d) => Math.sin(d * DEG)), cos: degrees.map((d) => Math.cos(d * DEG)) };
}

/**
 * A set of stars in the frame a chart is drawn about, ready to be placed many times. A solve
 * varies neither the frame nor the epoch.
 *
 * @param {Float64Array} sky of-date right ascension and declination, interleaved
 * @param {GaituParams} base its frame and epoch
 * @returns {{pd: Float64Array, sin: Float64Array, cos: Float64Array}} polar distances, and the
 *          sine and cosine of each longitude
 */
export function starsInFrame(sky, { frame, epoch }) {
  const n = sky.length / 2;
  const lon = new Float64Array(n);
  const pd = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const at = frame === ECLIPTIC ? toFrame(sky[2 * i], sky[2 * i + 1], epoch, ECLIPTIC) : null;
    lon[i] = at ? at[0] : sky[2 * i];
    pd[i] = 90 - (at ? at[1] : sky[2 * i + 1]);
  }
  return { pd, ...sinesOf(lon) };
}

/**
 * skyToPixel for a set of stars from starsInFrame.
 *
 * @param {Object} stars
 * @param {GaituParams} p
 * @param {Float64Array} out filled with x and y, interleaved, NaN where skyToPixel answers null
 * @returns {Float64Array} out
 */
export function placeStars({ pd, sin, cos }, p, out) {
  const { cx, cy, chirality } = p;
  const s0 = Math.sin(p.phi0 * DEG);
  const c0 = Math.cos(p.phi0 * DEG);
  for (let i = 0; i < pd.length; i++) {
    const r = pd[i] < 0 || pd[i] > 180 ? NaN : radiusForPolarDistance(pd[i], p);
    out[2 * i] = cx + r * (sin[i] * c0 - cos[i] * s0);
    out[2 * i + 1] = cy + chirality * r * (cos[i] * c0 + sin[i] * s0);
  }
  return out;
}

/**
 * Image pixels back to sky coordinates of the chart's epoch.
 * @returns {number[]|null} [right ascension in [0, 360), declination], degrees
 */
export function pixelToSky(x, y, p, plane) {
  const dx = x - p.cx;
  const dy = y - p.cy;
  if (plane && plane.law !== AZIMUTHAL) {
    const u = dx / p.s;
    const v = (dy / p.s) * p.chirality;
    const c = Math.cos(p.phi0 * DEG);
    const n = Math.sin(p.phi0 * DEG);
    return plane.toSky(u * c + v * n, u * n - v * c, p.epoch);
  }
  const pd = polarDistanceForRadius(Math.hypot(dx, dy), p);
  if (pd === null) return null;
  let lon = Math.atan2(dx, p.chirality * dy) * RAD + p.phi0;
  lon = ((lon % 360) + 360) % 360;

  // Always return equatorial coordinates, whatever the chart's frame.
  return fromFrame(lon, 90 - pd, p.epoch, p.frame);
}

/**
 * The model as a transform pair: forward takes J2000 (without proper motion) and precesses to
 * p.epoch; inverse returns of-date coordinates.
 */
export function toProjectionModel(p) {
  const matrix = precessionMatrixJ2000ToDate(p.epoch);
  return {
    forward(raJ2000, decJ2000) {
      const d = equatorialOfDate(raJ2000, decJ2000, 0, 0, p.epoch, matrix);
      return skyToPixel(d.ra, d.dec, p);
    },
    inverse(x, y) {
      const sky = pixelToSky(x, y, p);
      if (!sky) return null;

      // Stay of-date: converting a clicked position to J2000 would claim the star never moved.
      return sky;
    },
  };
}

// ---- Parameter vector packing ----

/**
 * The names argument expresses the null hypothesis: omit a1 and a2 and they stay at base.
 * Freeze by omission, never by penalty, so the parameter count stays true.
 */
export function packParams(p, names = FREE_PARAMS) {
  return names.map((k) => p[k]);
}

export function unpackParams(vec, base, names = FREE_PARAMS) {
  const p = { ...base };
  names.forEach((k, i) => {
    p[k] = vec[i];
  });
  return p;
}

/**
 * A starting guess from the three engraved circles. They stand at polar distances latitude,
 * 90 and 180 - latitude: the limits of always and never visible stars, and the equator.
 *
 * @param {{cx: number, cy: number, r: number}[]} circles inner, equator, outer
 * @param {number} latitudeDeg observing latitude the chart was drawn for
 */
export function seedFromCircles(circles, latitudeDeg = 35) {
  const [inner, equator, outer] = circles;
  const cx = (inner.cx + equator.cx + outer.cx) / 3;
  const cy = (inner.cy + equator.cy + outer.cy) / 3;
  const pdInner = latitudeDeg;
  const pdOuter = 180 - latitudeDeg;

  // With u = pd / 90 the law is linear in (s, s a1, s a2).
  const rows = [
    [pdInner, inner.r],
    [90, equator.r],
    [pdOuter, outer.r],
  ];
  const A = rows.map(([pd]) => {
    const u = pd / 90;
    return [pd, pd * u, pd * u * u];
  });
  const b = rows.map(([, r]) => r);
  const c = solve3(A, b);
  if (!c) return { cx, cy, s: equator.r / 90, phi0: 0, a1: 0, a2: 0, chirality: 1, epoch: 1080 };
  const s = c[0];
  return { cx, cy, s, phi0: 0, a1: c[1] / s, a2: c[2] / s, chirality: 1, epoch: 1080 };
}

// Gaussian elimination with partial pivoting.
function solve3(A, b) {
  const m = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let r = col + 1; r < 3; r++) {
      if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    }
    if (Math.abs(m[pivot][col]) < 1e-12) return null;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let c = col; c < 4; c++) m[r][c] -= f * m[col][c];
    }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}
