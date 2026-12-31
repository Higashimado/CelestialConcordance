/** sky-raster.js - the chart's pixels registered as a projection, so sky canvases can draw it. */

import { addCoordinateTransforms, getProjection } from '../vendor/js/cc-vendor.js';
import { CHART_CODE, wrap180 } from './projections.js';

// The transformation now drawing. Read it from the registered closures, never capture it:
// OpenLayers keeps the first function registered.
let model = null;

// The canvases by projection code, swapped on a change of chart for the same reason.
const canvases = new Map();

// Which canvas is showing, and therefore which one a chart pixel is being measured against.
let active = null;

// The last finite scale: a chart pixel off the modelled disc has none.
let lastScale = 1;

// Canvas metres per chart pixel at the middle of the chart, and the places to measure it.
let unit = 1;
let middles = [];

let attached = false;

// Codes already carrying a pair: a second registration would sit behind the first.
const attachedCodes = new Set();

// ---- Registration ----

/**
 * Register transforms between chart pixels and every sky canvas, or swap the model in use. Build
 * each pair from the canvas's own functions: a pair OpenLayers cannot compose is the identity.
 *
 * @param {Object} chartModel forward(ra, dec) gives image pixels, of-date degrees; inverse undoes
 * @param {number[]} centre image pixels to measure the opening scale at
 * @param {Object[]} [skyCanvases] the modes from js/modes.js that warp the chart
 */
export function attachChartRaster(chartModel, centre, skyCanvases = []) {
  model = chartModel;
  for (const canvas of skyCanvases) canvases.set(canvas.code, canvas);
  if (!active || !canvases.has(active)) active = skyCanvases[0]?.code || null;
  const chart = getProjection(CHART_CODE);
  if (!chart) throw new Error('the chart projection must be created before its transforms are attached');

  // Try the paper's middle first: a conic's centre is off paper, the stone's middle off the sky.
  const [left, bottom, right, top] = chart.getExtent();
  middles = [[(left + right) / 2, (bottom + top) / 2], centre];
  measureUnit();

  for (const code of canvases.keys()) {
    if (attachedCodes.has(code)) continue;
    attachedCodes.add(code);
    splitWide(getProjection(code));
    addCoordinateTransforms(
      code,
      chart,
      (c) => {
        const rd = canvases.get(code).skyAt(c[0] * INWARD, c[1] * INWARD);
        return rd ? skyToChart(rd[0], rd[1]) : NOWHERE.slice();
      },
      (c) => {
        const rd = chartToSky(c);
        return rd ? canvases.get(code).forward(rd[0], rd[1]) : [NaN, NaN];
      }
    );
  }

  if (attached) return;

  addCoordinateTransforms(
    'EPSG:4326',
    chart,
    (c) => skyToChart(c[0], c[1]),
    (c) => {
      const rd = chartToSky(c);
      return rd ? [wrap180(rd[0]), rd[1]] : [NaN, NaN];
    }
  );

  // Keep this: OpenLayers would otherwise measure chart pixels on the WGS84 ellipsoid.
  chart.setGetPointResolution(chartPointResolution);

  // Off the paper OpenLayers goes by the unit alone; without one it takes canvas metres for chart
  // pixels and prints the sheet twice.
  chart.getMetersPerUnit = () => unit;
  splitWide(chart);
  attached = true;
}

/**
 * Cut large quads up before judging them: OpenLayers drops one whose corners all miss the paper,
 * even with the sheet inside. Only global projections are subdivided, on both sides.
 */
function splitWide(projection) {
  projection.isGlobal = () => true;
}

/**
 * Follow the canvas showing, since the scale is measured on it: a law's scale varies with
 * latitude, and a wrong one picks the wrong source zoom level.
 */
export function setRasterCanvas(mode) {
  if (!mode?.code || !canvases.has(mode.code)) return;
  active = mode.code;
  measureUnit();
}

// ---- The two directions ----

// Read this share in from a canvas edge, where one meridian stands on both sides.
const INWARD = 1 - 1e-11;

// A point off the sky. Infinite, never NaN: OpenLayers skips NaN corners and drops quads wrongly.
const NOWHERE = [Infinity, Infinity];

function skyToChart(raDeg, decDeg) {
  const px = model && model.forward(raDeg, decDeg);
  return px && Number.isFinite(px[0]) && Number.isFinite(px[1]) ? [px[0], -px[1]] : [NaN, NaN];
}

function chartToSky(c) {
  const rd = model && model.inverse(c[0], -c[1]);
  return rd && Number.isFinite(rd[0]) && Number.isFinite(rd[1]) ? rd : null;
}

// ---- Scale ----

function measureUnit() {
  const found = middles.map((at) => chartToCanvasScale(at, 1)).find((scale) => Number.isFinite(scale) && scale > 0);
  unit = found ?? 1;
  lastScale = unit;
}

/**
 * A chart pixel's size on the showing canvas, in chart units. Measured, since it depends on the
 * transformation; the reprojection picks its source zoom level by it.
 */
function chartPointResolution(resolution, point) {
  const measured = chartToCanvasScale(point, resolution);
  if (Number.isFinite(measured) && measured > 0) {
    lastScale = measured / resolution;
    return measured / unit;
  }

  return (lastScale / unit) * resolution;
}

function chartToCanvasScale(point, resolution) {
  const half = resolution / 2;
  const left = chartToCanvasPoint([point[0] - half, point[1]]);
  const right = chartToCanvasPoint([point[0] + half, point[1]]);
  const down = chartToCanvasPoint([point[0], point[1] - half]);
  const up = chartToCanvasPoint([point[0], point[1] + half]);
  if (!left || !right || !down || !up) return NaN;

  const width = Math.hypot(right[0] - left[0], right[1] - left[1]);
  const height = Math.hypot(up[0] - down[0], up[1] - down[1]);
  return (width + height) / 2;
}

function chartToCanvasPoint(c) {
  const canvas = canvases.get(active);
  const rd = canvas && chartToSky(c);
  if (!rd) return null;
  const pt = canvas.forward(rd[0], rd[1]);
  return pt && Number.isFinite(pt[0]) && Number.isFinite(pt[1]) ? pt : null;
}
