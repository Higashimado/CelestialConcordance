/** circles.js - least squares circles, for measuring the engraved rings on the stone. */

import { levenbergMarquardt } from './lm.js';

/**
 * Kasa's algebraic circle fit: one linear solve with no starting guess. Biased toward small radii
 * on a short arc, so use it as a seed only.
 *
 * @param {number[][]} points [x, y] pairs
 * @returns {{cx: number, cy: number, r: number}|null} null when the points are collinear
 */
export function fitCircleAlgebraic(points) {
  const n = points.length;
  if (n < 3) return null;

  // Centre first: raw pixel coordinates lose most significant figures in the normal equations.
  let mx = 0;
  let my = 0;
  for (const [x, y] of points) {
    mx += x;
    my += y;
  }
  mx /= n;
  my /= n;

  let suu = 0;
  let svv = 0;
  let suv = 0;
  let suuu = 0;
  let svvv = 0;
  let suvv = 0;
  let svuu = 0;
  for (const [x, y] of points) {
    const u = x - mx;
    const v = y - my;
    suu += u * u;
    svv += v * v;
    suv += u * v;
    suuu += u * u * u;
    svvv += v * v * v;
    suvv += u * v * v;
    svuu += v * u * u;
  }

  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-9 * Math.max(1, suu * svv)) return null;
  const b1 = (suuu + suvv) / 2;
  const b2 = (svvv + svuu) / 2;
  const a = (b1 * svv - b2 * suv) / det;
  const b = (b2 * suu - b1 * suv) / det;
  const rsq = a * a + b * b + (suu + svv) / n;
  if (!(rsq > 0)) return null;

  return { cx: mx + a, cy: my + b, r: Math.sqrt(rsq) };
}

/**
 * Geometric circle fit: minimises orthogonal distance, maximum likelihood for isotropic Gaussian
 * point errors.
 *
 * @param {number[][]} points [x, y] pairs
 * @param {Object} [seed] a starting circle; the algebraic fit supplies one when omitted
 * @returns {{cx, cy, r, rms, residuals, n, converged}|null}
 */
export function fitCircle(points, seed) {
  const n = points.length;
  if (n < 3) return null;
  const start = seed || fitCircleAlgebraic(points);
  if (!start) return null;

  const residual = (p) => {
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      out[i] = Math.hypot(points[i][0] - p[0], points[i][1] - p[1]) - p[2];
    }
    return out;
  };

  const out = levenbergMarquardt(residual, [start.cx, start.cy, start.r], {
    typicalScale: [start.r, start.r, start.r],
  });
  const residuals = Array.from(out.residuals);
  const rms = Math.sqrt(out.rss / n);

  return { cx: out.x[0], cy: out.x[1], r: out.x[2], rms, residuals, n, converged: out.converged };
}

/**
 * Fit several rings struck from one compass point, sharing a centre.
 *
 * @param {number[][][]} rings one array of [x, y] pairs per ring, inner to outer
 * @returns {{cx, cy, radii, rms, perRing, n, converged}|null}
 */
export function fitConcentricCircles(rings) {
  const usable = rings.filter((ring) => ring && ring.length >= 3);
  if (usable.length === 0) return null;
  const seeds = usable.map((ring) => fitCircleAlgebraic(ring));
  if (seeds.some((s) => !s)) return null;

  const cx0 = seeds.reduce((a, s) => a + s.cx, 0) / seeds.length;
  const cy0 = seeds.reduce((a, s) => a + s.cy, 0) / seeds.length;
  const total = usable.reduce((a, ring) => a + ring.length, 0);
  const start = [cx0, cy0, ...seeds.map((s) => s.r)];
  const typical = [seeds[0].r, seeds[0].r, ...seeds.map((s) => s.r)];

  const residual = (p) => {
    const out = new Float64Array(total);
    let k = 0;
    for (let g = 0; g < usable.length; g++) {
      const r = p[2 + g];
      for (const [x, y] of usable[g]) {
        out[k++] = Math.hypot(x - p[0], y - p[1]) - r;
      }
    }
    return out;
  };

  const out = levenbergMarquardt(residual, start, { typicalScale: typical });
  const radii = [];
  for (let g = 0; g < usable.length; g++) radii.push(out.x[2 + g]);

  const perRing = [];
  let k = 0;
  for (let g = 0; g < usable.length; g++) {
    let sum = 0;
    for (let i = 0; i < usable[g].length; i++) {
      const e = out.residuals[k++];
      sum += e * e;
    }
    perRing.push({ r: radii[g], n: usable[g].length, rms: Math.sqrt(sum / usable[g].length) });
  }

  return {
    cx: out.x[0],
    cy: out.x[1],
    radii,
    rms: Math.sqrt(out.rss / total),
    perRing,
    n: total,
    converged: out.converged,
  };
}

/**
 * Pixels per degree implied by a ring at a known polar distance. Keep it per ring: averaging
 * hides whether the scale varies with radius.
 */
export function pixelsPerDegree(radiusPx, polarDistanceDeg) {
  if (!(polarDistanceDeg > 0)) return null;
  return radiusPx / polarDistanceDeg;
}
