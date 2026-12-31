/** lm.js - Levenberg-Marquardt least squares, with a numeric Jacobian for whoever has none. */

// No DOM and no Node built-ins: the browser and the command line solver run this same file.

// Cube root of machine epsilon: the optimal step for a central difference.
const FD_EPS = Math.cbrt(Number.EPSILON);

const DEFAULTS = {
  maxIterations: 200,
  ftol: 1e-12,
  xtol: 1e-12,
  gtol: 1e-14,
  lambda0: 1e-3,
};

/**
 * Minimise the sum of squared residuals. For a weighted fit, scale each residual by the square
 * root of its weight.
 *
 * @param {function(Float64Array, Float64Array=): (Float64Array|number[])} residual
 *        may fill and return the buffer given as second argument
 * @param {Float64Array|number[]} x0
 * @param {Object} [options]
 * @param {Float64Array|number[]} [options.typicalScale] each parameter's magnitude; supply it
 * @param {function(Float64Array): Float64Array} [options.jacobian] shaped as numericJacobian's
 * @returns {Object} x, residuals, rss, iterations, converged, reason, covariance, sigma, jacobian
 */
export function levenbergMarquardt(residual, x0, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const n = x0.length;
  const x = Float64Array.from(x0);
  const typ = Float64Array.from(o.typicalScale || new Array(n).fill(1));
  const slopes = o.jacobian || ((at) => numericJacobian(residual, at, typ, m));
  let r = Float64Array.from(residual(x));
  const m = r.length;
  let spare = new Float64Array(m);
  if (m < n) throw new Error(`least squares needs at least ${n} residuals, got ${m}`);
  let rss = dot(r, r);
  if (!Number.isFinite(rss)) throw new Error('the residual at the starting point is not finite');

  let lambda = o.lambda0;
  let nu = 2;
  let reason = 'iteration cap';
  let converged = false;
  let iterations = 0;
  let J = null;

  for (; iterations < o.maxIterations; iterations++) {
    J = slopes(x);
    const A = normalMatrix(J, m, n);
    const g = normalGradient(J, r, m, n);
    if (infNorm(g) < o.gtol) {
      reason = 'gradient';
      converged = true;
      break;
    }

    let accepted = false;
    for (let inner = 0; inner < 40 && !accepted; inner++) {
      const step = solveDamped(A, g, lambda, n);
      if (!step) {
        lambda *= nu;
        nu *= 2;
        continue;
      }
      const xNew = new Float64Array(n);
      for (let k = 0; k < n; k++) xNew[k] = x[k] + step[k];
      const rNew = held(residual(xNew, spare));
      const rssNew = dot(rNew, rNew);

      // Gain ratio: actual reduction over the reduction the linear model predicted.
      let predicted = 0;
      for (let k = 0; k < n; k++) {
        predicted += step[k] * (lambda * Math.max(A[k * n + k], 1e-12) * step[k] - g[k]);
      }
      const rho = predicted > 0 && Number.isFinite(rssNew) ? (rss - rssNew) / predicted : -1;

      if (rho > 0) {
        const dropped = rss - rssNew;
        const stepNorm = Math.sqrt(dot(step, step));
        const xNorm = Math.sqrt(dot(x, x));
        x.set(xNew);
        spare = r;
        r = rNew;
        rss = rssNew;
        accepted = true;
        lambda *= Math.max(1 / 3, 1 - Math.pow(2 * rho - 1, 3));
        nu = 2;
        if (dropped < o.ftol * (rss + o.ftol)) {
          reason = 'relative reduction';
          converged = true;
        } else if (stepNorm < o.xtol * (xNorm + o.xtol)) {
          reason = 'step size';
          converged = true;
        }
      } else {
        lambda *= nu;
        nu *= 2;
      }
    }

    if (!accepted) {
      reason = 'no step reduced the residual';
      break;
    }
    if (converged) break;
  }

  // Standard errors come from the undamped normal matrix, whatever damping the run ended on.
  const sigma = m > n ? Math.sqrt(rss / (m - n)) : NaN;

  // A cap of zero iterations never enters the loop.
  if (!J) J = slopes(x);
  const covariance = covarianceFrom(J, m, n, sigma);

  // The Jacobian is returned for the caller's leverage calculation.
  return { x, residuals: r, rss, iterations: iterations + 1, converged, reason, covariance, sigma, jacobian: J };
}

/**
 * Central-difference Jacobian, row-major with one row per residual. Hold a closed-form Jacobian
 * to it: a transposed or sign-flipped one can still converge, to the wrong place.
 */
export function numericJacobian(residual, x, typicalScale, m) {
  const n = x.length;
  const J = new Float64Array(m * n);
  const probe = Float64Array.from(x);
  const ahead = new Float64Array(m);
  const behind = new Float64Array(m);
  for (let k = 0; k < n; k++) {
    const h = FD_EPS * Math.max(Math.abs(x[k]), Math.abs(typicalScale[k]), 1e-300);
    probe[k] = x[k] + h;
    const plus = residual(probe, ahead);
    probe[k] = x[k] - h;
    const minus = residual(probe, behind);
    probe[k] = x[k];
    const inv = 1 / (2 * h);
    for (let i = 0; i < m; i++) J[i * n + k] = (plus[i] - minus[i]) * inv;
  }
  return J;
}

// ---- Linear Algebra ----

/**
 * Cholesky factor, lower triangular, or null when A is not positive definite; a rank deficient
 * system is expected, and the caller raises the damping.
 */
export function cholesky(A, n) {
  const L = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = A[i * n + j];
      for (let k = 0; k < j; k++) sum -= L[i * n + k] * L[j * n + k];
      if (i === j) {
        if (!(sum > 0)) return null;
        L[i * n + i] = Math.sqrt(sum);
      } else {
        L[i * n + j] = sum / L[j * n + j];
      }
    }
  }
  return L;
}

export function choleskySolve(L, b, n) {
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = b[i];
    for (let k = 0; k < i; k++) sum -= L[i * n + k] * y[k];
    y[i] = sum / L[i * n + i];
  }
  const out = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let sum = y[i];
    for (let k = i + 1; k < n; k++) sum -= L[k * n + i] * out[k];
    out[i] = sum / L[i * n + i];
  }
  return out;
}

// ---- Internals ----

function solveDamped(A, g, lambda, n) {
  const B = Float64Array.from(A);
  for (let k = 0; k < n; k++) {
    // Damp by the normal matrix's diagonal, never the identity: parameters differ in units.
    B[k * n + k] += lambda * Math.max(A[k * n + k], 1e-12);
  }
  const L = cholesky(B, n);
  if (!L) return null;
  const rhs = new Float64Array(n);
  for (let k = 0; k < n; k++) rhs[k] = -g[k];
  const step = choleskySolve(L, rhs, n);
  for (let k = 0; k < n; k++) {
    if (!Number.isFinite(step[k])) return null;
  }
  return step;
}

function normalMatrix(J, m, n) {
  const A = new Float64Array(n * n);
  for (let k = 0; k < n; k++) {
    for (let l = k; l < n; l++) {
      let sum = 0;
      for (let i = 0; i < m; i++) sum += J[i * n + k] * J[i * n + l];
      A[k * n + l] = sum;
      A[l * n + k] = sum;
    }
  }
  return A;
}

function normalGradient(J, r, m, n) {
  const g = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let sum = 0;
    for (let i = 0; i < m; i++) sum += J[i * n + k] * r[i];
    g[k] = sum;
  }
  return g;
}

function covarianceFrom(J, m, n, sigma) {
  if (!Number.isFinite(sigma)) return null;
  const A = normalMatrix(J, m, n);
  const L = cholesky(A, n);
  if (!L) return null;
  const C = new Float64Array(n * n);
  const unit = new Float64Array(n);
  const varScale = sigma * sigma;
  for (let k = 0; k < n; k++) {
    unit.fill(0);
    unit[k] = 1;
    const col = choleskySolve(L, unit, n);
    for (let i = 0; i < n; i++) C[i * n + k] = col[i] * varScale;
  }
  return C;
}

/** What a residual handed back, as an array this file may keep. */
const held = (r) => (r instanceof Float64Array ? r : Float64Array.from(r));

function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

function infNorm(v) {
  let best = 0;
  for (let i = 0; i < v.length; i++) best = Math.max(best, Math.abs(v[i]));
  return best;
}
