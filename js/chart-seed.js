/** chart-seed.js - the opening geometry a solve starts from, and the limits that follow. */

import { ECLIPTIC, frameOf } from './sky-frame.js';
import { plateSimilarity, platePlane } from './fit/plate.js';

// A reader's own chart has nothing measured, so these defaults follow from the image size.

// Reach, in polar distance, of a chart that states none and has no engraved circles.
const REACH_DEG = 150;

// Years a solve scans when the chart does not say.
const EPOCH_RANGE = [900, 1300];

// Latitude the circles are read against (Kaifeng and Suzhou lie close to it).
const LATITUDE_DEG = 35;

/**
 * @typedef {Object} ChartSeed
 * @property {Object} params cx, cy, s, phi0, a1, a2, chirality, epoch
 * @property {number[]} circles polar distance of each engraved circle, empty if none
 * @property {number} reachDeg how far out the chart is drawn, in polar distance
 * @property {number[]} epochRange the years a solve may scan
 * @property {number} latitudeDeg the latitude the circles were surveyed from
 * @property {boolean} fixedEpoch whether the epoch is known rather than solved for
 */

/**
 * The opening geometry for a chart. A row may name a measurement file, carry the values inline or
 * say nothing; all three give the same shape.
 *
 * @param {Object} entry a catalogue row
 * @param {number[]} size the image, in pixels
 * @returns {Promise<ChartSeed>}
 */
export async function loadSeed(entry, size) {
  return normaliseSeed(await readSeed(entry), size, entry);
}

/** The measurements a row points at, if any. Fetched apart, while the image is still loading. */
export async function readSeed(entry) {
  if (!entry.seed) return null;
  if (typeof entry.seed !== 'string') return entry.seed;
  const resp = await fetch(entry.seed);
  if (!resp.ok) throw new Error('chart geometry request failed: ' + resp.status);
  return resp.json();
}

/**
 * The geometry of an unclicked chart: its own plane laid on its own paper. An undeclared chirality
 * defaults to sky-view (-1), wrong for a globe-view chart until the row declares it. The radial
 * corrections stay zero: they are results of the solve.
 */
export function derivedSeed(size, epoch, entry) {
  return paramsFrom(plateSimilarity(entry, size, epoch), epoch);
}

/** The placement as the six numbers the model varies, which is four of it and two zeroes. */
function paramsFrom(placed, epoch) {
  const { cx, cy, s, phi0, chirality } = placed;
  return { cx, cy, s, phi0, a1: 0, a2: 0, chirality, epoch };
}

/**
 * One shape out of the three ways a chart can describe itself.
 * @param {Object|null} measured a file of measurements, or null
 * @param {number[]} size the image, in pixels
 * @param {Object} entry the catalogue row
 * @returns {ChartSeed}
 */
export function normaliseSeed(measured, size, entry = {}) {
  const frame = frameOf(entry);

  // On an ecliptic chart precession is a drift in longitude that phi0 absorbs, so the epoch is an
  // input there, never a result.
  const fixedEpoch = !!entry.epoch || frame === ECLIPTIC;

  // A known year is the whole scan range, so a solve never re-dates the chart.
  const known = entry.epoch && [entry.epoch, entry.epoch];
  const epochRange = known || entry.epochRange || measured?.epochRange || EPOCH_RANGE;
  const fallbackEpoch = entry.epoch ?? Math.round((epochRange[0] + epochRange[1]) / 2);
  const placed = plateSimilarity(entry, size, fallbackEpoch);
  const params = { ...paramsFrom(placed, fallbackEpoch), ...(measured?.params || {}) };

  // The row's chirality outranks both the derived default and a seed file.
  if (entry.chirality === 1 || entry.chirality === -1) params.chirality = entry.chirality;

  // Drawing surfaces read the frame (which pole) from params.
  params.frame = frame;

  // A measured file lists circles as objects; keep their polar distances.
  const circles = (measured?.circles || []).map((c) => c.polarDistance).filter((d) => Number.isFinite(d));

  return {
    params,
    circles,
    // The projection's provenance and the pixel placement's are separate facts: a measured law may
    // still be only framed onto its paper.
    placement: { ...platePlane(entry), pixels: placed.measured },
    reachDeg: entry.reachDeg ?? (circles.length ? Math.max(...circles) + 5 : REACH_DEG),
    epochRange,
    latitudeDeg: entry.latitudeDeg ?? measured?.latitudeDeg ?? LATITUDE_DEG,
    fixedEpoch,
  };
}

/**
 * The latitude the chart stops at, in its own frame (declination, or ecliptic latitude): 90 minus
 * the outermost engraved circle, or minus the reach. Past it the model only extrapolates.
 */
export function latFloorFor(seed) {
  return 90 - (seed.circles.length ? Math.max(...seed.circles) : seed.reachDeg);
}
