/** chart-mask.js - which part of an image is the chart, and clipping it to that on the sky. */

import { applyTransform } from '../vendor/js/cc-vendor.js';
import { latFloorFor } from './chart-seed.js';
import { decLimits, POLE_LIMIT } from './modes.js';
import { toFrame } from './sky-frame.js';

// Boundary sampling step, degrees of right ascension, so the projection can bend it.
const SAMPLE_DEG = 2;

// Just short of a half turn: exactly 180 folds to -180 on the Mercator canvas.
const HALF_TURN = 179.99;

// Share of the sheet's writing outside its disc that is erased.
const HUSH = 0.9;

/**
 * The outline of the sky a chart claims to show, stated in the sky so rotation cannot disturb it.
 * It runs from one side of the canvas's cut to the other: a ring crossing the cut encloses nothing
 * and hides the whole chart.
 *
 * @param {number} floor the southern limit
 * @param {number} ceiling the northern one
 * @param {number} [middle] the longitude opposite the canvas's cut
 * @returns {number[][]} longitude and latitude pairs in the chart's own frame, closed
 */
export function maskRing(floor, ceiling, middle = 0) {
  const [from, to] = [middle - HALF_TURN, middle + HALF_TURN];
  const ring = [];
  for (let lon = from; lon <= to; lon += SAMPLE_DEG) ring.push([lon, floor]);
  ring.push([to, floor]);
  for (let lon = to; lon >= from; lon -= SAMPLE_DEG) ring.push([lon, ceiling]);
  ring.push([from, ceiling]);
  return ring;
}

/**
 * The disc drawn on a sheet: about its own middle, as far as the nearest side of the paper.
 *
 * @param {number[][]} edge the corners of the sheet
 * @param {number[]} at
 * @returns {{at: number[], radius: number}}
 */
export function discIn(edge, at) {
  const reaches = edge.map(([ax, ay], i) => {
    const [bx, by] = edge[(i + 1) % edge.length];
    return Math.abs((bx - ax) * (ay - at[1]) - (ax - at[0]) * (by - ay)) / Math.hypot(bx - ax, by - ay);
  });
  return { at, radius: Math.min(...reaches) };
}

/** Whether a point is inside a closed outline. */
export function insideOutline(outline, [x, y]) {
  let within = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [ax, ay] = outline[i];
    const [bx, by] = outline[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
  }
  return within;
}

/**
 * How far south a chart claims to reach. A sheet placed by its own anchor or footprint needs no
 * limit: it ends where its paper does.
 */
function claimedFloor(entry, geometry) {
  return entry.projection?.anchor || entry.footprint ? -90 : latFloorFor(geometry);
}

/**
 * How far south a generated line is drawn over a chart, in its own latitude or declination. A
 * northern chart stops at its claimed reach; one holding southern sky runs to POLE_LIMIT.
 */
export function lineFloor(entry, geometry) {
  const floor = latFloorFor(geometry);
  const { projection, footprint } = entry;
  return projection?.lat1 === -90 || footprint?.dec - footprint?.radius < floor ? -POLE_LIMIT : floor;
}

// How many places are read across a sheet and down it.
const READINGS = 12;

// The share of a sheet a canvas has to show to be offered for it.
const SHOWN = 0.4;

/**
 * The ids of the sky canvases that can show a chart; a sheet past a canvas's edge would leave it
 * blank.
 *
 * @param {Object} o
 * @param {Object} o.entry the catalogue row
 * @param {Object} o.chart from chart-source, for its size
 * @param {Object<string, Object>} o.modes
 * @param {Object} o.geometry the chart's normalised seed
 * @param {number} o.epoch the year the sky is read at
 * @param {function(number, number): (number[]|null)} o.toSky image pixels to the sky
 * @returns {Set<string>}
 */
export function canvasesShowing({ entry, chart, modes, geometry, epoch, toSky }) {
  const [left, top, right, bottom] = entry.sheet ?? [0, 0, ...chart.size];
  const floor = claimedFloor(entry, geometry);
  const places = [];
  for (let i = 0.5; i < READINGS; i++) {
    for (let j = 0.5; j < READINGS; j++) {
      const at = toSky(left + ((right - left) * i) / READINGS, top + ((bottom - top) * j) / READINGS);
      if (!at || !Number.isFinite(at[0]) || !Number.isFinite(at[1])) continue;
      const lat = toFrame(at[0], at[1], epoch, geometry.params.frame)[1];
      const { rim } = entry;
      const isDrawn = rim ? 90 - (rim.pole === 'south' ? -lat : lat) <= rim.radius : lat >= floor;
      if (isDrawn) places.push(at);
    }
  }
  const shows = (mode) => places.filter(([ra, dec]) => mode.project(ra, dec)).length >= SHOWN * places.length;
  return new Set(
    Object.values(modes)
      .filter((mode) => mode.warpsChart && shows(mode))
      .map((mode) => mode.id)
  );
}

/**
 * What to hold a chart to on the canvas now showing, as ChartMask.set takes it.
 *
 * @param {Object} o
 * @param {Object} o.entry the catalogue row; `sheet` is the chart's surface within the photograph,
 *        as left, top, right, bottom in image pixels, absent where the image is all paper
 * @param {Object} o.chart from chart-source, for its pixel to map coordinate
 * @param {Object} o.mode the canvas
 * @param {Object} o.geometry the chart's normalised seed
 * @param {boolean} [o.mount] show what lies around the sheet on the chart's own canvas
 * @param {number[]|null} [o.middle] the middle of a round chart's disc, in map coordinates; the
 *        sheet outside the disc is then faint, because the controls lie over it
 * @returns {{ring: number[][], project: function, disc: Object|null}|null}
 */
export function outlineFor({ entry, chart, mode, geometry, mount, middle }) {
  if (mode.id === 'chart') {
    if (mount || !(entry.sheet || middle)) return null;
    const [left, top, right, bottom] = entry.sheet ?? [0, 0, ...chart.size];
    const ring = [
      [left, top],
      [right, top],
      [right, bottom],
      [left, bottom],
    ];
    const edge = ring.map(([x, y]) => chart.imageToMap(x, y));
    return { ring, project: chart.imageToMap, disc: middle ? discIn(edge, middle) : null };
  }
  const [canvasFloor, ceiling] = decLimits(mode);
  const floor = Math.max(canvasFloor, claimedFloor(entry, geometry));
  return { ring: maskRing(floor, ceiling, mode.params?.lon0), project: mode.place, disc: null };
}

/**
 * Hold a layer to its chart's own outline. Without it the model maps the southern sky onto opaque
 * blank stone, which paints a Mercator canvas solid.
 */
export class ChartMask {
  /** @param {Object} layer any OpenLayers layer with a canvas renderer */
  constructor(layer) {
    this.ring = null;
    this.project = null;
    this.disc = null;
    layer.on('prerender', (e) => this._clip(e));
    layer.on('postrender', (e) => this._release(e));
  }

  /**
   * @param {Object|null} o from outlineFor, or null to draw the whole image
   * @param {number[][]} o.ring the outline, in whichever pair `project` takes
   * @param {function(number, number): (number[]|null)} o.project that pair to map coordinates
   * @param {{at: number[], radius: number}|null} [o.disc] what to keep at full strength
   */
  set(o) {
    this.ring = o ? o.ring : null;
    this.project = o ? o.project : null;
    this.disc = o?.disc ?? null;
  }

  _clip(e) {
    // Clear first, so a frame that does not clip never restores an unsaved state.
    this._clipped = false;
    if (!this.ring || !this.project) return;
    const ctx = e.context;
    const transform = e.frameState.coordinateToPixelTransform;
    ctx.save();
    ctx.beginPath();
    let started = false;
    for (const [a, b] of this.ring) {
      const coordinate = this.project(a, b);
      if (!coordinate) continue;

      // The layer canvas is scaled and rotated, so go through the event's transform.
      const pixel = applyTransform(transform, [coordinate[0], coordinate[1]]);
      applyTransform(e.inversePixelTransform, pixel);
      if (!Number.isFinite(pixel[0]) || !Number.isFinite(pixel[1])) continue;
      if (started) ctx.lineTo(pixel[0], pixel[1]);
      else {
        ctx.moveTo(pixel[0], pixel[1]);
        started = true;
      }
    }
    if (!started) {
      ctx.restore();
      return;
    }
    ctx.closePath();
    ctx.clip();
    this._clipped = true;
  }

  /** Erase most of what was just drawn outside the disc. */
  _hush(e) {
    const { at, radius } = this.disc;
    const place = ([x, y]) => {
      const pixel = applyTransform(e.frameState.coordinateToPixelTransform, [x, y]);
      return applyTransform(e.inversePixelTransform, pixel);
    };
    const [x, y] = place(at);
    const [rx, ry] = place([at[0] + radius, at[1]]);
    const { width, height } = e.context.canvas;
    const outside = new Path2D();
    outside.rect(0, 0, width, height);
    outside.arc(x, y, Math.hypot(rx - x, ry - y), 0, 2 * Math.PI);
    e.context.save();
    e.context.globalCompositeOperation = 'destination-out';
    e.context.globalAlpha = HUSH;
    e.context.fill(outside, 'evenodd');
    e.context.restore();
  }

  _release(e) {
    if (this._clipped && this.disc) this._hush(e);
    if (this._clipped) e.context.restore();
    this._clipped = false;
  }
}
