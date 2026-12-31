/** graticule.js - a star chart's reference lines, and the stroker for any sky polyline. */

import { neatRoom } from './desk.js';
import { canvasFont } from './tokens.js';
import { ECLIPTIC, fromFrame, toFrame } from './sky-frame.js';

// Sampling step along a line, in degrees, so any projection can bend it.
const SAMPLE_DEG = 2;

// Meridians stop short of the pole to keep the chart's centre legible.
const POLE_GAP_DEG = 1;

// Northernmost parallel.
const DEC_CEILING = 80;

// Grid strength; the two great circles are drawn in full.
const GRID_ALPHA = 0.55;

// ---- Geometry ----

/**
 * The grid, in sky coordinates of the given year.
 *
 * @param {Object} o
 * @param {number} o.year the epoch drawn; only the ecliptic depends on it
 * @param {number} o.raStep degrees between meridians
 * @param {number} o.decStep degrees between parallels
 * @param {number} o.decFloor the southern limit of this canvas
 * @param {boolean} [o.ecliptic] include the oblique great circle (ecliptic, or equator on an
 *        ecliptic chart)
 * @param {string} [o.frame] which pole the chart is drawn about, from js/sky-frame.js
 * @returns {Array<{kind: string, ra?: number, dec?: number, points: number[][]}>}
 */
export function graticuleLines({ year, raStep, decStep, decFloor, ecliptic = true, frame }) {
  const lines = [];

  // The grid is in the chart's own frame, so an ecliptic chart swaps equator and ecliptic.
  // The kinds name the circle, which decides solid or dashed.
  const ecl = frame === ECLIPTIC;

  for (let dec = DEC_CEILING; dec >= decFloor; dec -= decStep) {
    const points = [];
    for (let ra = 0; ra <= 360; ra += SAMPLE_DEG) points.push([ra % 360, dec]);
    lines.push({ kind: dec === 0 ? (ecl ? 'ecliptic' : 'equator') : 'parallel', dec, points });
  }

  const top = 90 - POLE_GAP_DEG;
  for (let ra = 0; ra < 360; ra += raStep) {
    const points = [];
    for (let dec = top; dec >= decFloor; dec -= SAMPLE_DEG) points.push([ra, dec]);
    points.push([ra, decFloor]);
    lines.push({ kind: 'meridian', ra, points });
  }

  if (ecliptic) {
    lines.push(
      ecl ? { kind: 'equator', points: equatorPoints(year) } : { kind: 'ecliptic', points: eclipticPoints(year) }
    );
  }
  return lines;
}

/** The mean ecliptic of a year in that year's equatorial coordinates. */
export function eclipticPoints(year) {
  return zeroLatitudeCircle((lon) => fromFrame(lon, 0, year, ECLIPTIC));
}

/** The equator of a year in that year's ecliptic coordinates, the oblique circle there. */
export function equatorPoints(year) {
  return zeroLatitudeCircle((lon) => toFrame(lon, 0, year, ECLIPTIC));
}

function zeroLatitudeCircle(at) {
  const points = [];
  for (let lon = 0; lon <= 360; lon += SAMPLE_DEG) points.push(at(lon));
  return points;
}

/** Grid spacing for a zoom level: one hour and ten degrees, halved from zoom 5. */
export function stepsForZoom(zoom) {
  return zoom >= 5 ? { raStep: 7.5, decStep: 5 } : { raStep: 15, decStep: 10 };
}

// ---- Labels ----

// Digits, h, sign and degree only, so the Latin size floor applies. Keep it a function: the style
// gate flags a size set directly.
function tickFont() {
  return canvasFont('--fs-micro', '11px');
}

/** Right ascension as a star chart writes it: whole hours, wrapped into 0h to 23h. */
export function hourLabel(ra) {
  const hours = ra / 15;
  const whole = Math.round(hours * 2) / 2;
  return Number.isInteger(whole) ? `${((whole % 24) + 24) % 24}h` : `${Math.floor(whole)}h30`;
}

/** Ecliptic longitude, written in degrees. */
export function lonLabel(deg) {
  return `${((Math.round(deg) % 360) + 360) % 360}°`;
}

/** Declination with its sign always written, because an unsigned one reads as north. */
export function decLabel(dec) {
  return `${dec > 0 ? '+' : ''}${dec}°`;
}

/**
 * Which line carries the other family's labels: the candidate putting most labels on screen, the
 * conventional one winning ties.
 */
function chooseReference(candidates, preferred, place, onScreen) {
  let best = null;
  for (const value of candidates) {
    let visible = 0;
    for (const other of place(value)) if (onScreen(other)) visible++;
    const wins = !best || visible > best.visible || (visible === best.visible && value === preferred);
    if (wins) best = { value, visible };
  }
  return best && best.visible > 0 ? best.value : null;
}

// ---- Painting ----

/**
 * Draw the grid through a caller's projection.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} o
 * @param {Array} o.lines from graticuleLines
 * @param {function(number, number): (number[]|null)} o.toScreen sky degrees to canvas pixels, null
 *        where this canvas cannot show the point
 * @param {number[]} o.size viewport width and height in CSS pixels
 * @param {Object} o.colours resolved tokens: grid, mark, ink, ground
 * @param {number} [o.alpha]
 * @param {boolean} [o.labels]
 * @param {boolean} [o.ringed] whether a ring round the chart already says which meridian is which
 * @param {string} [o.frame] the chart's pole, which makes meridian labels hours or degrees
 */
export function paintGraticule(
  ctx,
  { lines, toScreen, size, colours, alpha = 1, labels = true, ringed = false, frame }
) {
  const [w, h] = size;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  for (const line of lines) {
    const heavy = line.kind === 'equator' || line.kind === 'ecliptic';
    ctx.strokeStyle = heavy ? colours.mark : colours.grid;
    ctx.globalAlpha = heavy ? alpha : alpha * GRID_ALPHA;
    ctx.lineWidth = heavy ? 1.2 : 0.8;

    // Solid equator, dashed ecliptic, as printed charts have it.
    ctx.setLineDash(line.kind === 'ecliptic' ? [5, 4] : []);
    strokePolyline(ctx, line.points, toScreen);
  }

  ctx.setLineDash([]);
  ctx.globalAlpha = alpha;
  if (labels) paintLabels(ctx, { lines, toScreen, w, h, colours, ringed, frame });
  ctx.restore();
}

/**
 * Several lines as one path, broken where the projection cannot place a point. One path, because a
 * stroke per segment over about a thousand figure segments costs too much.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number[][][]} paths polylines of [ra, dec]
 * @param {function(number, number): (number[]|null)} toScreen
 */
export function strokePolylines(ctx, paths, toScreen) {
  ctx.beginPath();
  for (const points of paths) tracePolyline(ctx, points, toScreen);
  ctx.stroke();
}

/**
 * The same, over a wider edge in a second colour, which parts a line from the engraving.
 *
 * @param {{line: string, rim: string, alpha: number, width?: number}} style
 */
export function strokeCased(ctx, paths, toScreen, { line, rim, alpha, width = 1 }) {
  ctx.strokeStyle = rim;
  ctx.lineWidth = width + 1.4;
  ctx.globalAlpha = alpha * 0.6;
  strokePolylines(ctx, paths, toScreen);
  ctx.strokeStyle = line;
  ctx.lineWidth = width;
  ctx.globalAlpha = alpha;
  strokePolylines(ctx, paths, toScreen);
}

// Steps shorter than this, in pixels, are never asked whether they cross the cut.
const SHORT_STEP = 40;

/**
 * Whether a step joins two sides of a projection's cut: there the step's midpoint lands beside one
 * end, not between them.
 */
function crossesCut(a, b, from, to, toScreen) {
  const span = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (span < SHORT_STEP) return false;
  const mid = toScreen(...skyMidpoint(a, b));
  if (!mid) return false;
  const near = Math.min(Math.hypot(mid[0] - from[0], mid[1] - from[1]), Math.hypot(mid[0] - to[0], mid[1] - to[1]));
  return near < span / 4;
}

/** Halfway along the great circle between two sky positions, in degrees. */
function skyMidpoint([ra1, dec1], [ra2, dec2]) {
  const D = Math.PI / 180;
  const x = Math.cos(dec1 * D) * Math.cos(ra1 * D) + Math.cos(dec2 * D) * Math.cos(ra2 * D);
  const y = Math.cos(dec1 * D) * Math.sin(ra1 * D) + Math.cos(dec2 * D) * Math.sin(ra2 * D);
  const z = Math.sin(dec1 * D) + Math.sin(dec2 * D);
  return [(Math.atan2(y, x) / D + 360) % 360, Math.atan2(z, Math.hypot(x, y)) / D];
}

/**
 * One line in screen pixels, as the unbroken runs it is drawn in.
 *
 * @param {number[][]} points [ra, dec] pairs
 * @param {function(number, number): (number[]|null)} toScreen
 * @returns {number[][][]}
 */
export function screenRuns(points, toScreen) {
  const runs = [];
  let run = null;
  let last = null;
  for (const sky of points) {
    const pt = toScreen(sky[0], sky[1]);
    if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
      run = null;
      continue;
    }
    if (run && crossesCut(last, sky, run.at(-1), pt, toScreen)) run = null;
    if (run) run.push(pt);
    else runs.push((run = [pt]));
    last = sky;
  }
  return runs;
}

/** One line, broken wherever the projection cannot place a point. */
function strokePolyline(ctx, points, toScreen) {
  ctx.beginPath();
  tracePolyline(ctx, points, toScreen);
  ctx.stroke();
}

function tracePolyline(ctx, points, toScreen) {
  for (const run of screenRuns(points, toScreen)) {
    ctx.moveTo(run[0][0], run[0][1]);
    for (let i = 1; i < run.length; i++) ctx.lineTo(run[i][0], run[i][1]);
  }
}

function paintLabels(ctx, { lines, toScreen, w, h, colours, ringed, frame }) {
  const decs = lines.filter((l) => l.dec !== undefined).map((l) => l.dec);
  const ras = lines.filter((l) => l.ra !== undefined).map((l) => l.ra);
  if (!decs.length || !ras.length) return;

  const margin = neatRoom(w) + 12;
  const onScreen = (pt) => pt && pt[0] > margin && pt[0] < w - margin && pt[1] > margin && pt[1] < h - margin;
  const refDec = chooseReference(decs, 0, (dec) => ras.map((ra) => toScreen(ra, dec)), onScreen);
  const refRa = chooseReference(ras, 0, (ra) => decs.map((dec) => toScreen(ra, dec)), onScreen);

  ctx.font = tickFont();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  // Keep the halo thin: a thick one closes the counters of small type.
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = colours.ground;
  ctx.fillStyle = colours.ink;

  if (refDec !== null && !ringed) {
    const along = frame === ECLIPTIC ? lonLabel : hourLabel;
    for (const ra of ras) drawLabel(ctx, toScreen(ra, refDec), along(ra), onScreen);
  }

  if (refRa !== null) {
    for (const dec of decs) drawLabel(ctx, toScreen(refRa, dec), decLabel(dec), onScreen);
  }
}

function drawLabel(ctx, pt, text, onScreen) {
  if (!onScreen(pt)) return;
  ctx.strokeText(text, pt[0], pt[1]);
  ctx.fillText(text, pt[0], pt[1]);
}
