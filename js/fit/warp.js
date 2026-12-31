/** warp.js - Allmaps' transformations fitted to the same control points, scored the same way. */

import { GcpTransformer } from '../../vendor/js/cc-vendor.js';
import { pressHelmert, pressLinear, rippaRbf } from './loo.js';
import { planeToPixel, radialScale, tangentialScale } from './model.js';
import { factorSpline } from './spline.js';
import { placeOn, skyLaw } from '../projections.js';
import { equatorialOfDate, precessionMatrixJ2000ToDate } from '../precession.js';
import { frameOf, fromFrame, toFrame } from '../sky-frame.js';

// The gaitu model in js/fit/model.js measures the chart; Allmaps' transformations here
// register any chart and absorb the surveyor's error.

/**
 * How Allmaps should read the image: flip resource y for globe-view (chirality +1), not for
 * sky-view (-1). Helmert alone cannot absorb a reflection, so a wrong value shows only there.
 */
export function handednessFor(chirality) {
  return { differentHandedness: chirality > 0 };
}

/**
 * minimum is the fewest points Allmaps' solver accepts without throwing or returning NaN;
 * dof counts both coordinates.
 */
export const WARP_TYPES = [
  { id: 'helmert', minimum: 2, dof: 4, family: 'rigid' },
  { id: 'polynomial1', minimum: 3, dof: 6, family: 'affine' },
  { id: 'polynomial2', minimum: 6, dof: 12, family: 'polynomial' },
  { id: 'polynomial3', minimum: 10, dof: 20, family: 'polynomial' },
  { id: 'thinPlateSpline', minimum: 3, dof: null, family: 'interpolating' },
];

const ARCMIN = 60;
const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

// twoOmega is the maximum angular deformation, log2sigma the area factor in octaves.
const DISTORTION_MEASURES = ['twoOmega', 'log2sigma', 'signDetJ'];

/**
 * The plane one chart is fitted in: its own frame (which pole) and its own projection law.
 * Keep it in degrees, never canvas metres: a cubic in coordinates of 1e7 loses all precision.
 *
 * @param {Object} [entry] the catalogue row, which declares frame and projection
 */
export function geoPlaneFor(entry) {
  const frame = frameOf(entry);
  const law = skyLaw(entry?.projection);
  return {
    frame,
    law: law.id,
    // In the chart's own longitude and latitude, which is what the fit works in.
    forward: law.forward,
    inverse: law.inverse,
    // From and to equatorial coordinates of a year.
    fromSky: (raDeg, decDeg, year) => {
      const f = toFrame(raDeg, decDeg, year, frame);
      return law.forward(f[0], f[1]);
    },
    toSky: (x, y, year) => {
      // Paper may repeat the sky: Bayer graduates the top of Cygnus past the full turn.
      const f = placeOn(law, x, y, true);
      return f && fromFrame(f[0], f[1], year, frame);
    },
  };
}

/** The plane of a chart that declares nothing: polar azimuthal equidistant. */
export const DEFAULT_PLANE = geoPlaneFor(null);

/**
 * Resolve control points to of-date sky positions and their geo plane coordinates.
 * `sky` is equatorial; `frameSky` is the same direction in the chart's frame, which the geo
 * plane and the radial/tangential split are built from.
 *
 * @param {Array} gcps the document's control points
 * @param {Object} catalog
 * @param {number} epoch the Julian year the sky is taken at
 * @param {Object} [plane] from geoPlaneFor, defaulting to the polar equidistant one
 */
export function resolveForWarp(gcps, catalog, epoch, plane = DEFAULT_PLANE) {
  const matrix = precessionMatrixJ2000ToDate(epoch);
  const points = [];
  for (const g of gcps) {
    if (g.enabled === false) continue;
    const i = catalog.byHip.get(g.hip);
    if (i === undefined) continue;
    const d = equatorialOfDate(catalog.ra[i], catalog.dec[i], catalog.pmra[i], catalog.pmdec[i], epoch, matrix);
    const frameSky = toFrame(d.ra, d.dec, epoch, plane.frame);
    points.push({
      hip: g.hip,
      resource: [g.resource[0], g.resource[1]],
      geo: plane.forward(frameSky[0], frameSky[1]),
      sky: [d.ra, d.dec],
      frameSky,
    });
  }
  return points;
}

/**
 * Fit one transformation and score it.
 *
 * @param {Array} points from resolveForWarp
 * @param {string} type an id from WARP_TYPES
 * @param {Object} [options]
 * @param {boolean} [options.crossValidate] score each point against a fit that did not see it.
 *        Rank on this: a spline's in-sample residual is zero by construction
 * @param {boolean} [options.distort] read how far the fit bends the sheet
 * @param {number} [options.chirality] which way round the chart was drawn; the default is
 *        Allmaps' own assumption
 */
export function fitWarp(points, type, options = {}) {
  const { crossValidate = true, distort = true, chirality = 1, plane = DEFAULT_PLANE } = options;
  const spec = WARP_TYPES.find((t) => t.id === type);
  if (!spec) throw new Error(`unknown transformation type: ${type}`);
  const row = { type, dof: spec.dof, minimum: spec.minimum, count: points.length, available: false };
  if (points.length < spec.minimum) {
    row.reason = `needs at least ${spec.minimum} points`;
    return row;
  }

  const transformer = build(points, type, chirality);
  if (!transformer) {
    row.reason = 'the solver refused this set';
    return row;
  }
  const factors = type === 'thinPlateSpline' ? solveSpline(transformer) : null;

  const residuals = [];
  for (const p of points) {
    const back = safeToResource(transformer, p.geo);
    const forward = safeToGeo(transformer, p.resource);
    const dx = back ? p.resource[0] - back[0] : NaN;
    const dy = back ? p.resource[1] - back[1] : NaN;

    // Model free sky measure: great circle angle from the clicked pixel's sky to the star.
    const arcmin = forward ? separationArcmin(plane.inverse(forward[0], forward[1]), p.frameSky) : NaN;
    residuals.push({ hip: p.hip, dx, dy, arcmin, predicted: back });
  }

  row.available = residuals.every((r) => Number.isFinite(r.dx));
  if (!row.available) {
    row.reason = 'the fitted transformation is degenerate on this set';
    return row;
  }
  row.transformer = transformer;
  row.residuals = residuals;
  row.rmsPx = rmsComponent(residuals);
  row.rmsArcmin = rmsOf(residuals.map((r) => r.arcmin));

  if (distort) row.distortion = distortionOf(transformer, points);

  if (crossValidate) row.loo = leaveOneOut(transformer, points, spec, chirality, plane, factors);
  return row;
}

/**
 * Solve a spline in both directions and hand Allmaps the coefficients. A system that cannot be
 * factored is left for Allmaps to refuse.
 *
 * @returns {{onStone: Object|null, onSky: Object|null}} the factors, from factorSpline
 */
function solveSpline(transformer) {
  const solve = (transformation) => {
    const factor = factorSpline(transformation.coefsArrayMatrix, transformation.pointCount);
    if (!factor) return null;
    const { destinationPoints } = transformation;
    transformation.setWeightsArrays([0, 1].map((axis) => factor.coefficients(destinationPoints.map((p) => p[axis]))));
    return factor;
  };
  return {
    onStone: solve(transformer.getToResourceTransformation()),
    onSky: solve(transformer.getToGeoTransformation()),
  };
}

/**
 * How far a fitted transformation bends the sheet, read off its Jacobian in the fit plane.
 * angularDeg is the rms of twoOmega, areaSpread the range of log2sigma (its value has no fixed
 * reference), folded a mixed sign of det J. That sign says nothing about handedness.
 */
function distortionOf(transformer, points) {
  const angles = [];
  const areas = [];
  let turned = 0;
  for (const p of points) {
    let d;
    try {
      d = transformer.distortionsAt(p.resource, DISTORTION_MEASURES);
    } catch {
      return null;
    }
    const angle = d?.get('twoOmega');
    const area = d?.get('log2sigma');
    if (!Number.isFinite(angle) || !Number.isFinite(area)) return null;
    angles.push(angle);
    areas.push(area);
    if (d.get('signDetJ') < 0) turned++;
  }
  return {
    angularDeg: RAD * Math.sqrt(angles.reduce((a, v) => a + v * v, 0) / angles.length),
    areaSpread: Math.max(...areas) - Math.min(...areas),
    folded: turned > 0 && turned < points.length,
  };
}

/**
 * Score every point against a fit that did not see it. The stone residual comes from the
 * sky-to-stone transformation and the sky one from the reverse: they are not inverses.
 * Returns null when the set is too small to lose a point.
 */
function leaveOneOut(transformer, points, spec, chirality, plane, factors) {
  if (points.length - 1 < spec.minimum) return null;

  const onStone = heldOut(transformer.getToResourceTransformation(), spec.id, points.length, factors?.onStone);
  const onSky = heldOut(transformer.getToGeoTransformation(), spec.id, points.length, factors?.onSky);
  if (!onStone || !onSky) return null;

  // Allmaps' frame may have y flipped; turn the residual back to image y.
  const down = handednessFor(chirality).differentHandedness ? -1 : 1;
  const { scale } = transformer.frame;
  const held = points.map((p, i) => ({
    hip: p.hip,
    dx: onStone[i][0] / scale,
    dy: (down * onStone[i][1]) / scale,
    arcmin: separationArcmin(plane.inverse(p.geo[0] - onSky[i][0], p.geo[1] - onSky[i][1]), p.frameSky),
  }));
  if (!held.every((h) => Number.isFinite(h.dx) && Number.isFinite(h.arcmin))) return null;
  return { rmsPx: rmsComponent(held), rmsArcmin: rmsOf(held.map((h) => h.arcmin)), held };
}

/**
 * One fitted transformation's held-out residuals, from the matrices it solved with. The
 * identity depends on how the family is solved.
 */
function heldOut(transformation, type, count, factor) {
  if (type === 'thinPlateSpline') {
    return factor ? rippaRbf(factor.inverseDiagonal(), ...transformation.rbfWeightsArrays) : null;
  }
  const residuals = [];
  for (let i = 0; i < count; i++) {
    const predicted = transformation.evaluateFunction(transformation.sourcePoints[i]);
    const actual = transformation.destinationPoints[i];
    residuals.push([actual[0] - predicted[0], actual[1] - predicted[1]]);
  }
  if (type === 'helmert') {
    const [x, y] = transformation.coefsArrayMatrices;
    return pressHelmert(x, y, residuals);
  }
  return pressLinear(transformation.coefsArrayMatrix, residuals);
}

/**
/**
 * The same by refitting, every solve Allmaps' own: the reference for the identities above and
 * for the spline coefficients handed over. For tests only.
 */
export function leaveOneOutBrute(points, type, spec, chirality, plane = DEFAULT_PLANE) {
  if (points.length - 1 < spec.minimum) return null;
  const held = [];
  for (let i = 0; i < points.length; i++) {
    const subset = points.filter((_, k) => k !== i);
    const transformer = build(subset, type, chirality);
    if (!transformer) return null;
    const back = safeToResource(transformer, points[i].geo);
    const forward = safeToGeo(transformer, points[i].resource);
    if (!back || !forward) return null;
    held.push({
      hip: points[i].hip,
      dx: points[i].resource[0] - back[0],
      dy: points[i].resource[1] - back[1],
      arcmin: separationArcmin(plane.inverse(forward[0], forward[1]), points[i].frameSky),
    });
  }
  if (!held.every((h) => Number.isFinite(h.dx) && Number.isFinite(h.arcmin))) return null;
  return { rmsPx: rmsComponent(held), rmsArcmin: rmsOf(held.map((h) => h.arcmin)), held };
}

/**
 * Every transformation, fitted to one set of control points at one epoch. The epoch is an
 * input: a warp can absorb an epoch difference into its coefficients.
 */
export function compareWarps(gcps, catalog, options = {}) {
  const epoch = options.epoch;
  const plane = options.plane || DEFAULT_PLANE;
  const points = resolveForWarp(gcps, catalog, epoch, plane);
  const types = options.types || WARP_TYPES.map((t) => t.id);
  const { crossValidate, distort, chirality } = options;
  const each = { crossValidate, distort, chirality, plane };
  return {
    epoch,
    count: points.length,
    points,
    rows: types.map((type) => fitWarp(points, type, each)),
  };
}

/**
 * The projection model scored by the same two measures, so it can stand in the same table.
 * @param {Array} points from resolveForWarp
 * @param {Object} model an object with skyToImage and imageToSky, closing over the params
 */
export function scoreModel(points, model) {
  const residuals = points.map((p) => {
    const back = model.skyToImage(p.sky[0], p.sky[1]);
    const forward = model.imageToSky(p.resource[0], p.resource[1]);
    return {
      hip: p.hip,
      dx: back ? p.resource[0] - back[0] : NaN,
      dy: back ? p.resource[1] - back[1] : NaN,
      arcmin: forward ? separationArcmin(forward, p.sky) : NaN,
      predicted: back,
    };
  });
  return {
    available: residuals.every((r) => Number.isFinite(r.dx)),
    residuals,
    rmsPx: rmsComponent(residuals),
    rmsArcmin: rmsOf(residuals.map((r) => r.arcmin)),
  };
}

/**
 * A residual field split radial and tangential in sky arcmin. Meaningful only for a chart with
 * a pole in its middle; the caller decides.
 *
 * @param {Array} residuals rows carrying dx and dy in image pixels
 * @param {Array} points from resolveForWarp, in the same order
 * @param {Object} params a centre, a scale, an azimuth origin and a handedness
 * @param {Object} [plane] from geoPlaneFor, the one the points were resolved on
 * @returns {{radialArcmin: number, tangentialArcmin: number, each: Array}|null} rms over the
 *          set, and `each` with both signed values per point, null where it has none
 */
export function skyChannels(residuals, points, params, plane = DEFAULT_PLANE) {
  const each = points.map((point, i) => channelsAt(residuals[i], point, params, plane));
  const used = each.filter(Boolean);
  if (!used.length) return null;
  return {
    radialArcmin: rmsOf(used.map((c) => c.radialArcmin)),
    tangentialArcmin: rmsOf(used.map((c) => c.tangentialArcmin)),
    each,
  };
}

/** One residual, out from the middle of the chart and across, each over its own scale. */
function channelsAt(residual, { geo, frameSky }, params, plane) {
  if (!residual || !Number.isFinite(residual.dx) || !Number.isFinite(residual.dy)) return null;
  const { chirality } = params;
  const reach = Math.hypot(geo[0], geo[1]);
  const [kr, kt] = scalesAt(frameSky, reach, params, plane);
  if (!(reach > 0) || !(kr > 0) || !(kt > 0)) return null;
  const [ux, uy] = planeToPixel(geo, { ...params, cx: 0, cy: 0, s: 1 / reach });
  return {
    radialArcmin: (ARCMIN * (residual.dx * ux + residual.dy * uy)) / kr,
    tangentialArcmin: (ARCMIN * chirality * (residual.dx * uy - residual.dy * ux)) / kt,
  };
}

// Meridian step for differencing a law's radius, degrees.
const SCALE_STEP_DEG = 1e-3;

/**
 * Pixels per degree of sky at one star, radial and tangential. The polar law takes the model's
 * scales; other laws are differenced away from the central pole.
 */
function scalesAt([lon, lat], reach, params, plane) {
  if (plane.law === DEFAULT_PLANE.law) {
    const kr = radialScale(90 - lat, params);
    return [kr, tangentialScale(90 - lat, params) ?? kr];
  }
  const pole = Math.sign(plane.inverse(0, 0)[1]);
  const further = plane.forward(lon, lat - pole * SCALE_STEP_DEG);
  const kr = (params.s * (Math.hypot(further[0], further[1]) - reach)) / SCALE_STEP_DEG;
  return [kr, (params.s * reach * DEG) / Math.cos(lat * DEG)];
}

/**
 * The same two distortion readings for the projection model, in closed form: Tissot's maximum
 * angular deformation 2 arcsin(|a - b| / (a + b)) and area factor a b.
 */
export function modelDistortion(points, params) {
  const angles = [];
  const areas = [];
  for (const p of points) {
    const polarDistance = 90 - p.frameSky[1];
    const a = radialScale(polarDistance, params);
    const b = tangentialScale(polarDistance, params);
    if (!(a > 0) || !(b > 0)) continue;
    angles.push(2 * Math.asin(Math.min(1, Math.abs(a - b) / (a + b))));
    areas.push(Math.log2(a * b));
  }
  if (!angles.length) return null;
  return {
    angularDeg: RAD * Math.sqrt(angles.reduce((t, v) => t + v * v, 0) / angles.length),
    areaSpread: Math.max(...areas) - Math.min(...areas),
    // A projection is a function of polar distance alone here, so it has no way to fold.
    folded: false,
  };
}

// ---- Helpers ----

/**
 * The frame the stone side is fitted in: centroid at the origin, mean radius one. A cubic in
 * raw pixels is numerically singular.
 */
function stoneFrame(points) {
  let cx = 0;
  let cy = 0;
  for (const p of points) {
    cx += p.resource[0];
    cy += p.resource[1];
  }
  cx /= points.length;
  cy /= points.length;

  let radius = 0;
  for (const p of points) radius += Math.hypot(p.resource[0] - cx, p.resource[1] - cy);
  radius /= points.length;

  // Coincident points: leave the scale at one.
  const scale = radius > 0 ? 1 / radius : 1;
  return {
    scale,
    to: (r) => [(r[0] - cx) * scale, (r[1] - cy) * scale],
    from: (r) => [r[0] / scale + cx, r[1] / scale + cy],
  };
}

function build(points, type, chirality) {
  const frame = stoneFrame(points);
  try {
    const fitted = new GcpTransformer(
      points.map((p) => ({ resource: frame.to(p.resource), geo: p.geo })),
      type,
      handednessFor(chirality)
    );
    return {
      frame,
      // Through the same frame: callers never see normalised coordinates.
      distortionsAt: (resource, measures) =>
        fitted.transformToGeo(frame.to(resource), { distortionMeasures: measures }, (g) => g).distortions,
      transformToGeo: (resource) => fitted.transformToGeo(frame.to(resource)),
      transformToResource: (geo) => frame.from(fitted.transformToResource(geo)),
      getToGeoTransformation: () => fitted.getToGeoTransformation(),
      getToResourceTransformation: () => fitted.getToResourceTransformation(),
    };
  } catch {
    // Allmaps throws on a set too small or singular.
    return null;
  }
}

function safeToResource(transformer, geo) {
  try {
    const out = transformer.transformToResource(geo);
    return Number.isFinite(out[0]) && Number.isFinite(out[1]) ? out : null;
  } catch {
    return null;
  }
}

function safeToGeo(transformer, resource) {
  try {
    const out = transformer.transformToGeo(resource);
    return Number.isFinite(out[0]) && Number.isFinite(out[1]) ? out : null;
  } catch {
    return null;
  }
}

/** Great circle angle between two [right ascension, declination] pairs, in arcminutes. */
export function separationArcmin(a, b) {
  const dec1 = a[1] * DEG;
  const dec2 = b[1] * DEG;
  const dRa = (a[0] - b[0]) * DEG;
  const dDec = dec1 - dec2;

  // Haversine: the cosine rule loses precision at arcminute separations.
  const h = Math.sin(dDec / 2) ** 2 + Math.cos(dec1) * Math.cos(dec2) * Math.sin(dRa / 2) ** 2;
  return (2 * Math.asin(Math.min(1, Math.sqrt(h))) * ARCMIN) / DEG;
}

function rmsComponent(list) {
  const sum = list.reduce((a, r) => a + r.dx * r.dx + r.dy * r.dy, 0);
  return Math.sqrt(sum / (2 * list.length));
}

function rmsOf(values) {
  return Math.sqrt(values.reduce((a, v) => a + v * v, 0) / values.length);
}
