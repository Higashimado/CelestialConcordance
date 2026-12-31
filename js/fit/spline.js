/** spline.js - a thin plate spline system, factored once for coefficients and held-out error. */

import { cholesky, choleskySolve } from './lm.js';

// The coefficients are worked out from one factor and handed to Allmaps as its weights;
// Allmaps still builds the system and evaluates the surface.

// The rows and columns the affine part borders the kernel with.
const BORDER = 3;

// A column of the border shorter than this, once the ones before it are taken out, leaves the
// plane under the surface undetermined.
const EPSILON = 1e-12;

/**
 * Factor a bordered spline system. Three reflections bring the border P to a triangle; applied
 * to both sides of the kernel K, they leave a positive definite block for Cholesky.
 *
 * @param {number[][]} system the bordered kernel matrix, as Allmaps builds it
 * @param {number} count how many of its rows are control points
 * @returns {{coefficients: function, inverseDiagonal: function}|null} null when the points do
 *          not fix a plane, two of them coincide, or there are no more than the plane takes
 */
export function factorSpline(system, count) {
  const m = count - BORDER;
  if (m < 1) return null;
  const K = Float64Array.from({ length: count * count }, (_, k) => system[Math.floor(k / count)][k % count]);
  const P = Array.from({ length: BORDER }, (_, j) =>
    Float64Array.from({ length: count }, (_, i) => system[i][count + j])
  );

  const mirrors = [];
  for (let j = 0; j < BORDER; j++) {
    const v = mirrorFor(P[j], j);
    if (!v) return null;
    for (const column of P) reflect(v, column);
    reflectBothSides(v, K, count);
    mirrors.push(v);
  }

  const inner = new Float64Array(m * m);
  for (let i = 0; i < m; i++) {
    const from = (i + BORDER) * count + BORDER;
    inner.set(K.subarray(from, from + m), i * m);
  }
  const L = cholesky(inner, m);
  if (!L) return null;

  return {
    // The coefficients that carry the surface through these values, one to a control point:
    // returns the kernel's, then the constant and the two slopes of the plane.
    coefficients(values) {
      const turned = Float64Array.from(values);
      for (const v of mirrors) reflect(v, turned);
      const inside = choleskySolve(L, turned.subarray(BORDER), m);

      // What the kernel leaves of the first three rows is the plane's, and P is a triangle there.
      const affine = new Array(BORDER);
      for (let i = BORDER - 1; i >= 0; i--) {
        let sum = turned[i];
        for (let k = 0; k < m; k++) sum -= K[i * count + BORDER + k] * inside[k];
        for (let j = i + 1; j < BORDER; j++) sum -= P[j][i] * affine[j];
        affine[i] = sum / P[i][i];
      }

      const kernel = new Float64Array(count);
      kernel.set(inside, BORDER);
      for (let j = BORDER - 1; j >= 0; j--) reflect(mirrors[j], kernel);
      return [...kernel, ...affine];
    },

    // The inverted system's diagonal entries for the control points.
    inverseDiagonal() {
      // Each is the squared length of a column of L^-1 Z', Z the remainder's basis: a row of
      // L^-1 behind three zeros with the reflections run back over it.
      const G = invertLower(L, m);
      const diagonal = new Float64Array(count);
      const row = new Float64Array(count);
      for (let i = 0; i < m; i++) {
        row.fill(0);
        row.set(G.subarray(i * m, i * m + i + 1), BORDER);
        for (let j = BORDER - 1; j >= 0; j--) reflect(mirrors[j], row);
        for (let k = 0; k < count; k++) diagonal[k] += row[k] * row[k];
      }
      return diagonal;
    },
  };
}

// ---- Helpers ----

/** Unit normal of the mirror that clears a column below its j-th entry, or null for no column. */
function mirrorFor(column, j) {
  const v = Float64Array.from(column, (x, i) => (i < j ? 0 : x));
  const length = Math.hypot(...v);
  if (!(length > EPSILON)) return null;
  v[j] += v[j] < 0 ? -length : length;
  const norm = Math.hypot(...v);
  return v.map((x) => x / norm);
}

function reflect(v, x) {
  let along = 0;
  for (let i = 0; i < x.length; i++) along += v[i] * x[i];
  for (let i = 0; i < x.length; i++) x[i] -= 2 * along * v[i];
}

/** The same mirror on both sides of a symmetric matrix, as one change of rank two. */
function reflectBothSides(v, K, n) {
  const w = new Float64Array(n);
  let along = 0;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = 0; k < n; k++) sum += K[i * n + k] * v[k];
    w[i] = sum;
    along += sum * v[i];
  }
  for (let i = 0; i < n; i++) w[i] = 2 * (w[i] - along * v[i]);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < n; k++) K[i * n + k] -= v[i] * w[k] + w[i] * v[k];
  }
}

/** The inverse of a lower triangle, row by row, each out of the rows above it. */
function invertLower(L, n) {
  const G = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    const d = 1 / L[i * n + i];
    for (let k = 0; k < i; k++) {
      const f = -L[i * n + k] * d;
      for (let j = 0; j <= k; j++) G[i * n + j] += f * G[k * n + j];
    }
    G[i * n + i] = d;
  }
  return G;
}
