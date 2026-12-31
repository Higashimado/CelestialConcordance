/** loo.js - the leave-one-out residual of a fit, read off the fit instead of refitting. */

import { Matrix, QrDecomposition } from '../../vendor/js/cc-vendor.js';

// Exact identities give the leave-one-out residual from the full fit, equal to refitting up to
// floating point. Allmaps builds every matrix; only linear algebra happens here.

// ---- Linear Least Squares ----

/**
 * Leave-one-out residuals for a fit whose components share one design matrix:
 * e_i^LOO = e_i / (1 - h_ii), with h_ii the leverage.
 *
 * @param {number[][]} design the rows Allmaps solved against, one per point
 * @param {number[][]} residuals in-sample [dx, dy] per point, same order
 * @returns {number[][]} held-out [dx, dy] per point, or null if the fit is saturated
 */
export function pressLinear(design, residuals) {
  const basis = orthonormal(design);
  const out = [];
  for (let i = 0; i < residuals.length; i++) {
    const slack = 1 - leverage(basis, i, i);

    // Leverage one: nothing is left to predict this point with. Report it, never clamp.
    if (!(Math.abs(slack) > EPSILON)) return null;
    out.push([residuals[i][0] / slack, residuals[i][1] / slack]);
  }
  return out;
}

/**
 * Leave-one-out residuals for a Helmert: e_i^LOO = (I - H_ii)^-1 e_i with a 2x2 block. The
 * stacked rows are all x then all y, so point i sits at rows i and N + i.
 *
 * @param {number[][]} designX the rows carrying each point's x equation
 * @param {number[][]} designY the same points' y equations
 * @param {number[][]} residuals in-sample [dx, dy] per point
 * @returns {number[][]} held-out [dx, dy] per point, or null if the fit is saturated
 */
export function pressHelmert(designX, designY, residuals) {
  const basis = orthonormal([...designX, ...designY]);
  const n = residuals.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = 1 - leverage(basis, i, i);
    const b = -leverage(basis, i, n + i);
    const c = -leverage(basis, n + i, i);
    const d = 1 - leverage(basis, n + i, n + i);
    const det = a * d - b * c;
    if (!(Math.abs(det) > EPSILON)) return null;
    const [ex, ey] = residuals[i];
    out.push([(d * ex - b * ey) / det, (a * ey - c * ex) / det]);
  }
  return out;
}

// ---- Radial Basis Interpolation ----

/**
 * Leave-one-out residuals for a thin plate spline: the point's coefficient over the matching
 * diagonal entry of the inverted system (Rippa 1999).
 *
 * @param {Float64Array} diagonal the inverted system's, one entry to a control point
 * @param {number[]} weightsX the radial basis coefficients for x
 * @param {number[]} weightsY the same for y
 * @returns {number[][]} held-out [dx, dy] per point, or null if a point rests on nothing
 */
export function rippaRbf(diagonal, weightsX, weightsY) {
  const out = [];
  for (let i = 0; i < diagonal.length; i++) {
    const d = diagonal[i];
    if (!(Math.abs(d) > EPSILON)) return null;
    out.push([weightsX[i] / d, weightsY[i] / d]);
  }
  return out;
}

// ---- Helpers ----

// A leverage this close to one, or a divisor this close to zero, leaves nothing held out.
const EPSILON = 1e-12;

/**
 * An orthonormal basis for the design matrix's columns, by QR. Never form A'A: it squares the
 * condition number and ruins a cubic's held-out residual.
 */
function orthonormal(design) {
  return new QrDecomposition(new Matrix(design)).orthogonalMatrix;
}

/** The hat matrix entry two rows share, which in an orthonormal basis is their dot product. */
function leverage(basis, i, j) {
  let total = 0;
  for (let k = 0; k < basis.columns; k++) total += basis.get(i, k) * basis.get(j, k);
  return total;
}
