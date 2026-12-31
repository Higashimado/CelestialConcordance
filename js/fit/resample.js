/** resample.js - the project's one seeded generator, and the bootstrap built on it. */

// Fixed seed: an interval must not move when its inputs have not.
const SEED = 20260905;

// Numerical Recipes' 32-bit linear congruential constants.
const MULTIPLIER = 1664525;
const INCREMENT = 1013904223;
const MODULUS = 4294967296;

const SAMPLES = 400;

// Fewer surviving draws than this and the quantiles are noise.
const MINIMUM_SAMPLES = 10;

// ---- Generators ----

/**
 * A seeded uniform generator on [0, 1).
 *
 * @param {number} [seed]
 * @returns {() => number}
 */
export function makeRng(seed = SEED) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, MULTIPLIER) + INCREMENT) >>> 0;
    return state / MODULUS;
  };
}

/**
 * Standard normal deviates by Box-Muller. The first uniform is floored above zero for the log.
 *
 * @param {() => number} rng
 * @returns {() => number}
 */
export function makeGauss(rng) {
  return () => {
    const u = Math.max(rng(), 1e-12);
    const v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
}

// ---- Bootstrap ----

/**
 * The 16th, 50th and 84th percentiles of a statistic under resampling with replacement. The
 * statistic takes a whole sample; a draw where it throws or is not finite is dropped.
 *
 * @param {Array} items the sample to draw from, one entry per independent observation
 * @param {(sample: Array) => number} statistic
 * @param {{samples?: number, rng?: () => number, minimum?: number}} [options]
 * @returns {{samples: number, median: number, low: number, high: number}|null}
 */
export function bootstrapQuantiles(items, statistic, options = {}) {
  const samples = options.samples ?? SAMPLES;
  const rng = options.rng ?? makeRng();
  const minimum = options.minimum ?? MINIMUM_SAMPLES;
  if (!items.length) return null;

  const drawn = [];
  for (let b = 0; b < samples; b++) {
    const sample = [];
    for (let i = 0; i < items.length; i++) sample.push(items[Math.floor(rng() * items.length)]);
    let value = NaN;
    try {
      value = statistic(sample);
    } catch {
      // Undefined under this draw: dropped, not counted.
    }
    if (Number.isFinite(value)) drawn.push(value);
  }
  if (drawn.length < minimum) return null;

  drawn.sort((a, b) => a - b);
  return {
    samples: drawn.length,
    median: quantile(drawn, 0.5),
    low: quantile(drawn, 0.16),
    high: quantile(drawn, 0.84),
  };
}

/**
 * Linear interpolation between order statistics. The input must already be sorted.
 *
 * @param {number[]} sorted
 * @param {number} q
 */
export function quantile(sorted, q) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Root mean square of the finite values.
 *
 * @param {number[]} values
 */
export function rms(values) {
  let sum = 0;
  let count = 0;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    sum += v * v;
    count++;
  }
  return count ? Math.sqrt(sum / count) : NaN;
}
