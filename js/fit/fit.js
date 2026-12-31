/** fit.js - the reverse solve: control points to a projection, an orientation and a date. */

import {
  FREE_PARAMS,
  packParams,
  unpackParams,
  skyToPixel,
  placeStars,
  starsInFrame,
  radiusForPolarDistance,
  radialScale,
  canonicalise,
  tangentialScale,
  pixelToSky,
} from './model.js';

// Use the warps' separation measure, so the two families' scores stay comparable.
import { compareWarps, separationArcmin, skyChannels } from './warp.js';
import { levenbergMarquardt } from './lm.js';
import { bootstrapQuantiles } from './resample.js';
import { equatorialOfDate, precessionMatrixJ2000ToDate, PRECESSION_YEARS } from '../precession.js';
import { toFrame } from '../sky-frame.js';

const DEG = Math.PI / 180;

/**
 * The free set under each hypothesis. H0 holds the radial law linear and is the default:
 * a1 and a2 correlate strongly and would fit scatter.
 */
export const H1_PARAMS = FREE_PARAMS;
export const H0_PARAMS = ['cx', 'cy', 's', 'phi0'];

// Finite difference scales. Fixed here because a1 and a2 start at zero.
const TYPICAL = { cx: 4000, cy: 4000, s: 30, phi0: 60, a1: 0.05, a2: 0.05 };

// Robust loss thresholds, in units of the residual component scatter. A point residual's
// length is Rayleigh distributed.
const HUBER_KNEE = 2.5;
const OUTLIER_MARK = 3.0;
const IRLS_PASSES = 3;

// Starting azimuths at the middle year of a scan. One start can make the wrong handedness
// look worse than it is.
const PHI0_STARTS = 8;

const DEFAULTS = {
  epochFrom: 900,
  epochTo: 1300,
  epochStep: 10,
  chirality: 'both',
  metric: 'sky',
  robust: true,
  leaveOneOut: true,
  bootstrap: 0,
  bootstrapWindow: 150,
};

/**
 * Solve the chart from matched control points.
 *
 * @param {{resource: number[], hip: number, enabled?: boolean, id?: string}[]} gcps
 * @param {import('../star-catalog.js').StarCatalog} catalog
 * @param {Object} options
 * @param {import('./model.js').GaituParams} options.seed the starting geometry, normally
 *        the one the three circles produced
 * @param {'sky'|'pixel'} [options.metric] see buildResidual
 * @returns {Object} the report, shaped for the chart’s own fit.json
 */
export function fitChart(gcps, catalog, options = {}) {
  const o = { ...DEFAULTS, ...options };
  if (!o.seed) throw new Error('fitChart needs a seed geometry');
  const { used, skipped } = resolvePoints(gcps, catalog);
  if (used.length < 3) {
    throw new Error(`the solve needs at least 3 usable control points, got ${used.length}`);
  }

  const chiralities = o.chirality === 'both' ? [1, -1] : [o.chirality];
  const runs = [];
  for (const chirality of chiralities) {
    for (const [hypothesis, names] of [
      ['H0', H0_PARAMS],
      ['H1', H1_PARAMS],
    ]) {
      const base = {
        ...o.seed,
        chirality,
        a1: hypothesis === 'H0' ? 0 : o.seed.a1,
        a2: hypothesis === 'H0' ? 0 : o.seed.a2,
      };
      runs.push({ hypothesis, names, chirality, ...runScan(used, catalog, base, names, o, null) });
    }
  }

  const chiralityRanking = rankChirality(runs, used.length);
  const chosen = chiralityRanking[0].chirality;
  const h0 = runs.find((r) => r.chirality === chosen && r.hypothesis === 'H0');
  const h1 = runs.find((r) => r.chirality === chosen && r.hypothesis === 'H1');

  // Reweight once, after the scan: inside it the weights and the epoch chase each other.
  const solution = o.robust ? refitRobust(used, catalog, h0, H0_PARAMS, o) : h0;

  const sky = skyAtEpoch(used, catalog, solution.best.params.epoch);
  const points = diagnose(used, sky, solution.best.params, catalog);
  const scatter = componentScatter(points);
  attachLeverage(points, solution.best.lm, H0_PARAMS.length);
  markPoints(points, scatter, used.length);

  const dof = 2 * used.length - (H0_PARAMS.length + 1);
  const interval = epochInterval(solution.curve, solution.best.rss, dof);
  const loo = o.leaveOneOut ? leaveOneOut(used, catalog, solution.best.params, H0_PARAMS, o) : null;
  const looH1 = o.leaveOneOut ? leaveOneOut(used, catalog, h1.best.params, H1_PARAMS, o) : null;
  const boot = o.bootstrap > 0 ? bootstrapEpoch(used, catalog, solution.best.params, H0_PARAMS, o) : null;

  if (loo) points.forEach((p, i) => (p.looDeltaRmsPx = loo.delta[i]));

  return {
    provenance: {
      generated: null,
      precession:
        'IAU 2006 P03, mean equator and equinox of date, no nutation, no frame bias, ' +
        `answerable over ${PRECESSION_YEARS[0]} to ${PRECESSION_YEARS[1]}`,
      properMotion: 'applied in the J2000 frame before precession, radial velocity ignored',
      catalogue: { source: catalog.source, epoch: catalog.epoch, magLimit: catalog.magLimit, n: catalog.n },
    },
    method: {
      metric: o.metric,
      loss: o.robust ? 'huber' : 'l2',
      huberKnee: HUBER_KNEE,
      irlsPasses: o.robust ? IRLS_PASSES : 0,
      seed: o.seed,
    },
    hypothesis: 'H0',
    input: { total: gcps.length, used: used.length, skipped },
    params: solution.best.params,
    standardErrors: standardErrors(solution.best.lm, H0_PARAMS),
    correlations: correlations(solution.best.lm, H0_PARAMS),
    radialLaw: radialLawSamples(solution.best.params, h1),
    epoch: {
      estimate: solution.best.params.epoch,
      interval68: interval,
      method: 'profile of the residual sum over trial epochs',
      bootstrap: boot,
      // The fit measures the pole the positions imply; phi0 absorbs the equinox rotation.
      systematic: {
        note: 'this measures the pole the positions imply, which is a date only if the surveyor got the pole right',
        poleMotionArcminPerCentury: 33.5,
        yearsPerArcminOfPoleError: 2.98,
      },
      scan: solution.curve,
    },
    chirality: {
      value: chosen,
      ranking: chiralityRanking,
      confident: chiralityRanking.length < 2 || chiralityRanking[1].rms / chiralityRanking[0].rms > HANDEDNESS_MARGIN,
      note: 'the model rotates and scales radially but cannot reflect, so the losing handedness is genuinely excluded',
    },
    hypotheses: compareHypotheses(h0, h1, used.length, loo, looH1, solution.best.params),
    residual: {
      rmsComponentPx: rms(points, (p) => [p.dx, p.dy]),
      rmsRadialPx: rms(points, (p) => [p.radialPx]),
      rmsTangentialPx: rms(points, (p) => [p.tangentialPx]),
      rmsRadialArcmin: rms(points, (p) => [p.radialArcmin]),
      rmsTangentialArcmin: rms(points, (p) => [p.tangentialArcmin]),
      componentScatterPx: scatter,
      // A residual dipole signals a wrong epoch or centre.
      harmonics: harmonics(points),
      flagged: points.filter((p) => p.flags.length).map((p) => ({ hip: p.hip, flags: p.flags })),
    },
    geometry: geometryCheck(points),
    points,
    crossValidation: loo ? { rmsPx: loo.rms, rmsArcmin: loo.rmsArcmin } : null,
  };
}

// ---- A Sheet On Its Own Plane ----

// How many times worse the losing handedness has to fit before the winning one is believed.
const HANDEDNESS_MARGIN = 3;

/**
 * Solve a chart the gaitu model is false of by a Helmert on its own plane, the year given.
 * Never fit such a chart with fitChart.
 *
 * @param {Array} gcps as for fitChart
 * @param {import('../star-catalog.js').StarCatalog} catalog
 * @param {Object} options
 * @param {import('./model.js').GaituParams} options.seed the current placement
 * @param {Object} options.plane the chart's own, from geoPlaneFor
 * @param {boolean} [options.centred] whether the pole is in its middle
 * @returns {Object} the parts of fitChart's report that a similarity has
 */
export function fitSheet(gcps, catalog, { seed, plane, centred = false }) {
  const rows = [seed.chirality, -seed.chirality].map((chirality) => {
    const { rows, points } = compareWarps(gcps, catalog, {
      epoch: seed.epoch,
      plane,
      chirality,
      types: ['helmert'],
      crossValidate: false,
      distort: false,
    });
    return { ...rows[0], points, chirality };
  });
  const [told, other] = rows;
  if (!told.available || !other.available) throw new Error(told.reason ?? other.reason);

  // Keep the chart's declared handedness unless the other fits plainly better.
  const plainly = (a, b) => b.rmsPx > HANDEDNESS_MARGIN * a.rmsPx && b.rmsPx > 1e-6;
  const turned = plainly(other, told);
  const chosen = turned ? other : told;

  const at = (q) => chosen.transformer.transformToResource(q);
  const [cx, cy] = at([0, 0]);
  const along = at([1, 0]);
  const x = along[0] - cx;
  const y = chosen.chirality * (along[1] - cy);
  const phi0 = (((Math.atan2(y, x) / DEG) % 360) + 360) % 360;
  const params = { ...seed, cx, cy, s: Math.hypot(x, y), phi0, a1: 0, a2: 0, chirality: chosen.chirality };

  const split = centred ? skyChannels(chosen.residuals, chosen.points, params, plane) : null;
  const points = chosen.residuals.map((r, i) => {
    const { sky, frameSky } = chosen.points[i];
    const ofDate = { ra: sky[0], dec: sky[1], polarDistance: 90 - frameSky[1] };
    return { ...r, ...split?.each[i], ofDate };
  });
  markPoints(points, componentScatter(points), points.length);

  return {
    params,
    epoch: { estimate: seed.epoch, interval68: null },
    chirality: { value: chosen.chirality, confident: turned || plainly(told, other) },
    points,
  };
}

// ---- Point Preparation ----

function resolvePoints(gcps, catalog) {
  const used = [];
  const skipped = [];
  for (const g of gcps) {
    if (g.enabled === false) {
      skipped.push({ hip: g.hip, why: 'disabled by hand' });
      continue;
    }
    const index = catalog.byHip.get(g.hip);
    if (index === undefined) {
      skipped.push({ hip: g.hip, why: 'not in the catalogue at this magnitude limit' });
      continue;
    }
    used.push({ px: g.resource[0], py: g.resource[1], hip: g.hip, index, id: g.id ?? null });
  }
  return { used, skipped };
}

/** Catalogue positions carried to the mean equator of a trial year, cached per point set. */
function skyAtEpoch(points, catalog, year) {
  let years = skies.get(points);
  if (!years) skies.set(points, (years = new Map()));
  let sky = years.get(year);
  if (!sky) years.set(year, (sky = precessed(points, catalog, year)));
  return sky;
}

// Keyed by the point array: build a new array for each solve and resample, never mutate one.
const skies = new WeakMap();

/** One year of it. Apply proper motion, or bright stars are flagged as misidentified. */
function precessed(points, catalog, year) {
  const matrix = precessionMatrixJ2000ToDate(year);
  const out = new Float64Array(points.length * 2);
  for (let i = 0; i < points.length; i++) {
    const k = points[i].index;
    const d = equatorialOfDate(catalog.ra[k], catalog.dec[k], catalog.pmra[k], catalog.pmdec[k], year, matrix);
    out[2 * i] = d.ra;
    out[2 * i + 1] = d.dec;
  }
  return out;
}

// ---- Residuals ----

/**
 * The residual function for one epoch. The sky metric divides radial and tangential parts,
 * about the chart's own pole, by scales frozen at base: compared solves need the same base.
 *
 * @returns {{residual: function, jacobian: (function|undefined)}} jacobian for 'sky' only
 */
export function buildResidual(points, sky, base, names, weights, metric) {
  const n = points.length;
  const chi = base.chirality;
  const kr = new Float64Array(n);
  const kt = new Float64Array(n);

  // Work out everything no parameter moves once.
  const stars = starsInFrame(sky, base);
  const { pd, sin, cos } = stars;
  if (metric === 'sky') {
    for (let i = 0; i < n; i++) {
      kr[i] = radialScale(pd[i], base) / 60;
      const t = tangentialScale(pd[i], base);

      // At the pole there is no tangential angle; use the radial scale to bound the leverage.
      kt[i] = t === null ? kr[i] : t / 60;
    }
  }

  const seen = Float64Array.from({ length: 2 * n }, (_, k) => (k % 2 ? points[k >> 1].py : points[k >> 1].px));
  const root = Float64Array.from({ length: n }, (_, i) => (weights ? Math.sqrt(weights[i]) : 1));

  const residual = (vec, buffer) => {
    const p = unpackParams(vec, base, names);
    const out = placeStars(stars, p, buffer ?? new Float64Array(2 * n));
    const s0 = Math.sin(p.phi0 * DEG);
    const c0 = Math.cos(p.phi0 * DEG);
    for (let i = 0; i < n; i++) {
      const w = root[i];
      if (Number.isNaN(out[2 * i])) {
        out[2 * i] = 1e6;
        out[2 * i + 1] = 1e6;
        continue;
      }

      // Observed minus predicted: a residual arrow runs from the model to the engraving.
      const dx = seen[2 * i] - out[2 * i];
      const dy = seen[2 * i + 1] - out[2 * i + 1];
      if (metric !== 'sky') {
        out[2 * i] = dx * w;
        out[2 * i + 1] = dy * w;
        continue;
      }
      const sn = sin[i] * c0 - cos[i] * s0;
      const cs = cos[i] * c0 + sin[i] * s0;
      out[2 * i] = ((dx * sn + chi * dy * cs) / kr[i]) * w;
      out[2 * i + 1] = ((dx * cs - chi * dy * sn) / kt[i]) * w;
    }
    return out;
  };
  if (metric !== 'sky') return { residual };

  const wanted = names.map((name) => FREE_PARAMS.indexOf(name));
  const placed = new Float64Array(2 * n);
  const radial = new Float64Array(FREE_PARAMS.length);
  const tangential = new Float64Array(FREE_PARAMS.length);

  const jacobian = (vec) => {
    const p = unpackParams(vec, base, names);
    const J = new Float64Array(2 * n * wanted.length);
    placeStars(stars, p, placed);
    const s0 = Math.sin(p.phi0 * DEG);
    const c0 = Math.cos(p.phi0 * DEG);
    for (let i = 0; i < n; i++) {
      if (Number.isNaN(placed[2 * i])) continue;
      const u = pd[i] / 90;
      const sn = sin[i] * c0 - cos[i] * s0;
      const cs = cos[i] * c0 + sin[i] * s0;
      const dx = seen[2 * i] - placed[2 * i];
      const dy = seen[2 * i + 1] - placed[2 * i + 1];

      // Rows follow FREE_PARAMS order: cx, cy, s, phi0, a1, a2.
      radial[0] = -sn;
      tangential[0] = -cs;
      radial[1] = -chi * cs;
      tangential[1] = chi * sn;
      const perScale = pd[i] * (1 + p.a1 * u + p.a2 * u * u);
      radial[2] = -perScale;
      radial[3] = -DEG * (dx * cs - chi * dy * sn);
      tangential[3] = DEG * (p.s * perScale + dx * sn + chi * dy * cs);
      radial[4] = -p.s * pd[i] * u;
      radial[5] = u * radial[4];

      const perRadial = root[i] / kr[i];
      const perTangential = root[i] / kt[i];
      const row = 2 * i * wanted.length;
      for (let k = 0; k < wanted.length; k++) {
        J[row + k] = radial[wanted[k]] * perRadial;
        J[row + wanted.length + k] = tangential[wanted[k]] * perTangential;
      }
    }
    return J;
  };
  return { residual, jacobian };
}

function solveAt(points, sky, base, names, weights, metric) {
  const { residual, jacobian } = buildResidual(points, sky, base, names, weights, metric);
  const lm = levenbergMarquardt(residual, packParams(base, names), {
    typicalScale: names.map((k) => TYPICAL[k]),
    jacobian,
  });

  // Canonicalise before anything reads the scale: the negated-scale twin fits as well.
  return { params: canonicalise(unpackParams(lm.x, base, names)), lm, rss: lm.rss };
}

// ---- Epoch ----

function runScan(points, catalog, base, names, o, weights) {
  // Find phi0 once, at the middle year, from several starts.
  const midYear = Math.round((o.epochFrom + o.epochTo) / 2);
  const midSky = skyAtEpoch(points, catalog, midYear);
  let anchor = null;
  for (let k = 0; k < PHI0_STARTS; k++) {
    const phi0 = base.phi0 + (360 * k) / PHI0_STARTS;
    const trial = solveAt(points, midSky, { ...base, phi0, epoch: midYear }, names, weights, o.metric);
    if (!anchor || trial.rss < anchor.rss) anchor = trial;
  }

  // Every year starts from these same parameters, never from its neighbour's answer: the
  // residual scales freeze at the start.
  const seeded = { ...anchor.params };

  const curve = [];
  let best = null;
  for (let year = o.epochFrom; year <= o.epochTo; year += o.epochStep) {
    const sky = skyAtEpoch(points, catalog, year);
    const r = solveAt(points, sky, { ...seeded, epoch: year }, names, weights, o.metric);
    curve.push({ year, rss: r.rss, rms: Math.sqrt(r.rss / (2 * points.length)) });
    if (!best || r.rss < best.rss) best = { year, ...r };
  }

  // Refine with a parabola vertex, accepted only if a real solve there is no worse.
  const i = curve.findIndex((c) => c.year === best.year);
  if (i > 0 && i < curve.length - 1) {
    const vertex = parabolaVertex(curve[i - 1], curve[i], curve[i + 1]);
    if (vertex !== null && vertex > o.epochFrom && vertex < o.epochTo) {
      const year = Math.round(vertex);
      const sky = skyAtEpoch(points, catalog, year);
      const r = solveAt(points, sky, { ...seeded, epoch: year }, names, weights, o.metric);
      if (r.rss <= best.rss) best = { year, ...r };
    }
  }
  best.params.epoch = best.year;
  return { curve, best, localMinima: countLocalMinima(curve) };
}

function parabolaVertex(a, b, c) {
  const den = a.rss * (b.year - c.year) + b.rss * (c.year - a.year) + c.rss * (a.year - b.year);
  if (Math.abs(den) < 1e-12) return null;
  const num =
    a.rss * (b.year * b.year - c.year * c.year) +
    b.rss * (c.year * c.year - a.year * a.year) +
    c.rss * (a.year * a.year - b.year * b.year);
  return num / (2 * den);
}

function countLocalMinima(curve) {
  let count = 0;
  for (let i = 1; i < curve.length - 1; i++) {
    if (curve[i].rss < curve[i - 1].rss && curve[i].rss < curve[i + 1].rss) count++;
  }
  return count;
}

/**
 * The one sigma interval on the epoch, off the profile curve: where the residual sum has risen
 * to rssMin (1 + 1/dof). A side that runs off the scanned range is reported open.
 */
function epochInterval(curve, rssMin, dof) {
  if (!(dof > 0)) return { low: null, high: null, open: 'both' };
  const threshold = rssMin * (1 + 1 / dof);
  let iMin = 0;
  for (let i = 1; i < curve.length; i++) {
    if (curve[i].rss < curve[iMin].rss) iMin = i;
  }

  const cross = (step) => {
    for (let i = iMin + step; i >= 0 && i < curve.length; i += step) {
      if (curve[i].rss >= threshold) {
        const prev = curve[i - step];
        const span = curve[i].rss - prev.rss;
        const t = Math.abs(span) < 1e-12 ? 0 : (threshold - prev.rss) / span;
        return prev.year + t * (curve[i].year - prev.year);
      }
    }
    return null;
  };

  const low = cross(-1);
  const high = cross(1);
  const open = low === null && high === null ? 'both' : low === null ? 'low' : high === null ? 'high' : null;
  return { low, high, threshold, open };
}

// ---- Robustness ----

/** The scale of one residual component, from the median absolute deviation (x 1.4826). */
function componentScatter(points) {
  const abs = [];
  for (const p of points) {
    if (Number.isFinite(p.dx)) abs.push(Math.abs(p.dx), Math.abs(p.dy));
  }
  return 1.4826 * median(abs);
}

/**
 * Huber reweighting and refit. Hold the weights fixed within a pass: Levenberg-Marquardt
 * accepts steps by comparing costs.
 */
function refitRobust(points, catalog, start, names, o) {
  let current = start;
  let previous = null;
  for (let pass = 0; pass < IRLS_PASSES; pass++) {
    const sky = skyAtEpoch(points, catalog, current.best.params.epoch);
    const diag = diagnose(points, sky, current.best.params, catalog);
    const scale = componentScatter(diag);
    if (!(scale > 0)) break;
    const weights = diag.map((p) => {
      const t = Math.hypot(p.dx, p.dy) / scale;
      return t <= HUBER_KNEE ? 1 : HUBER_KNEE / t;
    });
    if (previous && weights.every((w, i) => Math.abs(w - previous[i]) < 1e-3)) break;
    previous = weights;
    current = runScan(points, catalog, current.best.params, names, o, weights);
  }
  return current;
}

/** Mark points for review. Never remove one: a large residual may be the engraver's error. */
function markPoints(points, scale, n) {
  const leverageLimit = (3 * (H0_PARAMS.length + 1)) / n;
  for (const p of points) {
    p.flags = [];
    p.normalised = scale > 0 ? Math.hypot(p.dx, p.dy) / scale : NaN;
    if (p.normalised > OUTLIER_MARK) p.flags.push('large-residual');
    if (p.leverage > leverageLimit) p.flags.push('high-leverage');
    if (p.cookD > 4 / n) p.flags.push('influential');
  }
}

function attachLeverage(points, lm, nParams) {
  const C = lm.covariance;
  const J = lm.jacobian;
  if (!C || !J || !Number.isFinite(lm.sigma) || lm.sigma <= 0) {
    for (const p of points) {
      p.leverage = NaN;
      p.cookD = NaN;
    }
    return;
  }

  // Hat matrix diagonal over each point's two rows; covariance / sigma^2 = (J'J)^-1.
  const inv = Float64Array.from(C, (v) => v / (lm.sigma * lm.sigma));
  const m = points.length;
  for (let i = 0; i < m; i++) {
    let h = 0;
    for (let row = 2 * i; row < 2 * i + 2; row++) {
      for (let a = 0; a < nParams; a++) {
        for (let b = 0; b < nParams; b++) {
          h += J[row * nParams + a] * inv[a * nParams + b] * J[row * nParams + b];
        }
      }
    }
    points[i].leverage = h;
    const rr = points[i].dx * points[i].dx + points[i].dy * points[i].dy;
    const denom = 2 * m * lm.sigma * lm.sigma;
    points[i].cookD = h < 1 ? ((h / (1 - h)) * rr) / denom : NaN;
  }
}

// ---- Diagnostics ----

/**
 * Per point: the residual in pixels, split radial and tangential about the chart's own pole,
 * each converted to arcmin by its own scale.
 */
function diagnose(points, sky, params, catalog) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const ra = sky[2 * i];
    const dec = sky[2 * i + 1];
    const [lon, lat] = toFrame(ra, dec, params.epoch, params.frame);
    const pd = 90 - lat;
    const q = skyToPixel(ra, dec, params);
    const dx = q ? p.px - q[0] : NaN;
    const dy = q ? p.py - q[1] : NaN;

    const psi = (lon - params.phi0) * DEG;
    const sn = Math.sin(psi);
    const cs = Math.cos(psi);
    const radialPx = dx * sn + params.chirality * dy * cs;
    const tangentialPx = dx * cs - params.chirality * dy * sn;
    const kr = radialScale(pd, params);
    const kt = tangentialScale(pd, params);

    out.push({
      hip: p.hip,
      id: p.id,
      label: catalog.proper[p.index] || catalog.bayer[p.index] || `HIP ${p.hip}`,
      mag: catalog.mag[p.index],
      resource: [p.px, p.py],
      predicted: q,
      ofDate: { ra, dec, polarDistance: pd },
      dx,
      dy,
      px: Math.hypot(dx, dy),
      radialPx,
      tangentialPx,
      radialArcmin: (60 * radialPx) / kr,
      tangentialArcmin: kt === null ? NaN : (60 * tangentialPx) / kt,
      psi,
      leverage: NaN,
      cookD: NaN,
      flags: [],
    });
  }
  return out;
}

/**
 * Azimuthal harmonics of the residual field, per channel. Order 0 is scale or orientation,
 * 1 is centre or epoch, 2 is an affine distortion.
 */
function harmonics(points, maxOrder = 3) {
  const good = points.filter((p) => Number.isFinite(p.radialPx));
  const n = good.length;
  const channel = (pick) => {
    const out = [];
    for (let m = 0; m <= maxOrder; m++) {
      if (m === 0) {
        out.push(Math.abs(good.reduce((a, p) => a + pick(p), 0) / n));
        continue;
      }
      let c = 0;
      let s = 0;
      for (const p of good) {
        c += pick(p) * Math.cos(m * p.psi);
        s += pick(p) * Math.sin(m * p.psi);
      }
      out.push((2 / n) * Math.hypot(c, s));
    }
    return out;
  };
  return { radialPx: channel((p) => p.radialPx), tangentialPx: channel((p) => p.tangentialPx) };
}

/**
 * Whether the spread of the control points can carry an answer. Polar distance span
 * matters most: the date signal grows beyond the celestial equator.
 */
function geometryCheck(points) {
  const pd = points.map((p) => p.ofDate.polarDistance).filter(Number.isFinite);
  if (!pd.length) return { adequate: false, warnings: ['no usable points'] };
  const octants = new Array(8).fill(0);
  for (const p of points) {
    const a = (((p.psi / DEG) % 360) + 360) % 360;
    octants[Math.floor(a / 45)]++;
  }
  const occupied = octants.filter((c) => c > 0).length;
  const span = Math.max(...pd) - Math.min(...pd);
  const beyond110 = pd.filter((v) => v > 110).length;
  const below60 = pd.filter((v) => v < 60).length;

  // Each warning has a code for the interface to translate; text goes to the fit file.
  const warnings = [];
  if (span < 50)
    warnings.push({ code: 'span', text: 'polar distance span under 50 degrees, the epoch is not measurable' });
  if (beyond110 < 4)
    warnings.push({
      code: 'outer',
      text: 'fewer than 4 points beyond polar distance 110, where the date signal is strongest',
    });
  if (below60 < 4) warnings.push({ code: 'inner', text: 'fewer than 4 points inside polar distance 60' });
  if (occupied < 5)
    warnings.push({ code: 'octants', text: 'control points occupy fewer than 5 of the 8 azimuth octants' });

  return {
    polarDistanceSpan: span,
    polarDistanceMin: Math.min(...pd),
    polarDistanceMax: Math.max(...pd),
    azimuthOctantsOccupied: occupied,
    maxOctantFraction: Math.max(...octants) / points.length,
    beyond110,
    below60,
    adequate: warnings.length === 0,
    warnings,
  };
}

// ---- Radial Law ----

/**
 * The radial law as radii at fixed polar distances: a1 and a2 correlate too strongly to
 * report singly. The departure from linearity comes from the free (H1) fit.
 */
function radialLawSamples(params, h1) {
  const at = [35, 60, 90, 120, 145];
  const free = h1 ? h1.best.params : null;
  return {
    note: 'radii, not coefficients: a1 and a2 correlate too strongly to report separately',
    samples: at.map((pd) => {
      const linear = params.s * pd;
      const modelled = radiusForPolarDistance(pd, params);
      const freeRadius = free ? radiusForPolarDistance(pd, free) : null;
      return {
        polarDistance: pd,
        radiusPx: modelled,
        radialScalePxPerDegree: radialScale(pd, params),
        tangentialScalePxPerDegree: tangentialScale(pd, params),
        departureFromLinearPx: modelled - linear,
        freeFitDepartureFromLinearPx: freeRadius === null ? null : freeRadius - free.s * pd,
      };
    }),
  };
}

// ---- Cross Validation ----

/**
 * Refit without each point in turn, at the settled epoch: the held-out error, and each
 * point's effect on the residual of the rest.
 */
function leaveOneOut(points, catalog, params, names, o) {
  if (points.length <= names.length + 1) return null;
  const sky = skyAtEpoch(points, catalog, params.epoch);
  const full = diagnose(points, sky, params, catalog);
  const rmsAll = Math.sqrt(full.reduce((a, p) => a + p.dx * p.dx + p.dy * p.dy, 0) / (2 * points.length));

  const delta = [];
  let cvSum = 0;

  // Held out in pixels, and in arcmin so that charts can be compared.
  let skySum = 0;
  let skyCount = 0;
  for (let i = 0; i < points.length; i++) {
    const subset = [];
    const subSky = new Float64Array((points.length - 1) * 2);
    let w = 0;
    for (let k = 0; k < points.length; k++) {
      if (k === i) continue;
      subset.push(points[k]);
      subSky[2 * w] = sky[2 * k];
      subSky[2 * w + 1] = sky[2 * k + 1];
      w++;
    }
    const r = solveAt(subset, subSky, params, names, null, o.metric);
    const held = diagnose([points[i]], sky.slice(2 * i, 2 * i + 2), r.params, catalog)[0];
    cvSum += held.dx * held.dx + held.dy * held.dy;
    const back = pixelToSky(points[i].px, points[i].py, r.params);
    if (back) {
      const sep = separationArcmin(back, [sky[2 * i], sky[2 * i + 1]]);
      if (Number.isFinite(sep)) {
        skySum += sep * sep;
        skyCount++;
      }
    }
    const heldOutRms = Math.sqrt(
      diagnose(subset, subSky, r.params, catalog).reduce((a, p) => a + p.dx * p.dx + p.dy * p.dy, 0) /
        (2 * subset.length)
    );
    delta.push(rmsAll - heldOutRms);
  }
  return {
    delta,
    rms: Math.sqrt(cvSum / (2 * points.length)),
    rmsArcmin: skyCount ? Math.sqrt(skySum / skyCount) : null,
  };
}

function bootstrapEpoch(points, catalog, params, names, o) {
  const window = {
    ...o,
    epochFrom: Math.max(o.epochFrom, params.epoch - o.bootstrapWindow),
    epochTo: Math.min(o.epochTo, params.epoch + o.bootstrapWindow),
  };

  // A degenerate resample may throw; bootstrapQuantiles drops that draw.
  const year = (sample) => runScan(sample, catalog, params, names, window, null).best.year;
  return bootstrapQuantiles(points, year, { samples: o.bootstrap });
}

// ---- Model Selection ----

/** H0 against H1. H1 wins only when every criterion holds; pdSpanAdequate is fixed true. */
function compareHypotheses(h0, h1, n, loo0, loo1, params) {
  const m = 2 * n;
  const k0 = H0_PARAMS.length + 2;
  const k1 = H1_PARAMS.length + 2;
  const rss0 = h0.best.rss;
  const rss1 = h1.best.rss;
  const df = H1_PARAMS.length - H0_PARAMS.length;
  const denomDf = m - (H1_PARAMS.length + 1);

  // H1 contains H0, so a larger rss1 means H1 failed to converge: clamp F to zero.
  const improved = rss0 - rss1;
  const f = denomDf > 0 && df > 0 ? Math.max(0, improved) / df / (rss1 / denomDf) : null;
  const p = f === null ? null : fPValue(f, df, denomDf);
  const deltaAicc = aicc(rss0, m, k0) - aicc(rss1, m, k1);
  const cvGain = loo0 && loo1 ? (loo0.rms - loo1.rms) / loo0.rms : null;
  const departure = radiusForPolarDistance(145, h1.best.params) - h1.best.params.s * 145;

  const criteria = {
    fTest: p !== null && p < 0.01,
    aicc: deltaAicc > 10,
    crossValidation: cvGain !== null && cvGain > 0.05,
    // A departure under the circle fit's own error, in pixels, is one the circles exclude.
    exceedsCircleScale: Math.abs(departure) > 8,
    pdSpanAdequate: true,
  };
  const preferred = Object.values(criteria).every(Boolean) ? 'H1' : 'H0';

  return {
    H0: {
      name: 'radial law linear',
      parameters: H0_PARAMS.length,
      rmsPx: Math.sqrt(rss0 / m),
      aicc: aicc(rss0, m, k0),
      crossValidatedRms: loo0 ? loo0.rms : null,
    },
    H1: {
      name: 'radial law free to curve',
      parameters: H1_PARAMS.length,
      rmsPx: Math.sqrt(rss1 / m),
      aicc: aicc(rss1, m, k1),
      crossValidatedRms: loo1 ? loo1.rms : null,
      params: h1.best.params,
    },
    deltaAicc,
    fStatistic: f,
    fDegreesOfFreedom: [df, denomDf],
    fPValue: p,
    largerModelConverged: improved >= 0,
    departureAt145Px: departure,
    criteria,
    preferred,
    statement:
      preferred === 'H0'
        ? 'The stars are consistent with the linear radial law the three engraved circles establish.'
        : 'The stars show a departure from the linear radial law that the engraved circles do not exclude.',
    scaleUsed: params.s,
  };
}

function aicc(rss, m, k) {
  const aic = m * Math.log(rss / m) + 2 * k;
  const denom = m - k - 1;
  return denom > 0 ? aic + (2 * k * (k + 1)) / denom : NaN;
}

function standardErrors(lm, names) {
  if (!lm.covariance) return null;
  const n = names.length;
  const out = {};
  for (let i = 0; i < n; i++) out[names[i]] = Math.sqrt(Math.max(0, lm.covariance[i * n + i]));
  return out;
}

function correlations(lm, names) {
  if (!lm.covariance) return null;
  const n = names.length;
  const C = lm.covariance;
  const matrix = [];
  for (let i = 0; i < n; i++) {
    const row = [];
    for (let j = 0; j < n; j++) {
      const d = Math.sqrt(C[i * n + i] * C[j * n + j]);
      row.push(d > 0 ? C[i * n + j] / d : NaN);
    }
    matrix.push(row);
  }
  return { order: names, matrix };
}

function rankChirality(runs, n) {
  const byChirality = new Map();
  for (const r of runs) {
    const prev = byChirality.get(r.chirality);
    if (!prev || r.best.rss < prev.best.rss) byChirality.set(r.chirality, r);
  }
  return [...byChirality.values()]
    .sort((a, b) => a.best.rss - b.best.rss)
    .map((r) => ({ chirality: r.chirality, rms: Math.sqrt(r.best.rss / (2 * n)) }));
}

// ---- Small Statistics ----

function rms(points, pick) {
  let sum = 0;
  let count = 0;
  for (const p of points) {
    for (const v of pick(p)) {
      if (!Number.isFinite(v)) continue;
      sum += v * v;
      count++;
    }
  }
  return count ? Math.sqrt(sum / count) : NaN;
}

function median(values) {
  if (!values.length) return NaN;
  const v = [...values].sort((a, b) => a - b);
  const h = v.length >> 1;
  return v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2;
}

/** The upper tail of an F distribution, through the regularised incomplete beta. */
export function fPValue(f, df1, df2) {
  if (!(f > 0)) return 1;
  const x = (df1 * f) / (df1 * f + df2);
  return 1 - incompleteBeta(df1 / 2, df2 / 2, x);
}

function incompleteBeta(a, b, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;

  // Reflect past the symmetry point, where the continued fraction converges slowly.
  if (x > (a + 1) / (a + b + 2)) return 1 - incompleteBeta(b, a, 1 - x);
  const lbeta = logGamma(a + b) - logGamma(a) - logGamma(b);
  const front = Math.exp(lbeta + a * Math.log(x) + b * Math.log(1 - x));
  return (front * betaContinuedFraction(a, b, x)) / a;
}

/** Lentz's algorithm for the beta continued fraction, both half steps written out. */
function betaContinuedFraction(a, b, x) {
  const tiny = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;

    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const step = d * c;
    h *= step;
    if (Math.abs(step - 1) < 1e-14) break;
  }
  return h;
}

function logGamma(z) {
  // Lanczos, g = 7, n = 9.
  const g = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  const x = z - 1;
  let a = g[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += g[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
