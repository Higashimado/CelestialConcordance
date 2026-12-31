/** figure-layer.js - the sky culture's figures as a canvas layer, beside the stars and the grid. */

import { Layer, applyTransform } from '../vendor/js/cc-vendor.js';
import { token } from './tokens.js';
import { screenRuns, strokeCased, strokePolylines } from './graticule.js';
import { asterismPaths } from './asterisms.js';
import { lodgePaths, boundaryPaths } from './sky-boundaries.js';

// Ring radius round a lit figure's stars, in pixels.
const RING = 9;

// Smallest ring that clears the star's disc, in pixels, and the share of the gap to the next star
// a ring may take.
const RING_MIN = 5;
const RING_SHARE = 0.42;

/**
 * The figures of one sky culture: asterisms, constellation boundaries and lodge dividers. One
 * layer, because all three share a year, a projection and a cache; each is switched by a flag.
 */
export class FigureCanvasLayer extends Layer {
  /**
   * @param {Object} o
   * @param {import('./star-catalog.js').StarCatalog} o.catalog
   * @param {function(number): Float64Array} o.sky the catalogue at a year, shared with
   *        the star layer so the precession runs once
   * @param {function(number, number): (number[]|null)} o.project of-date sky to map
   *        coordinates, the same function the star layer is given
   * @param {{lines: number[][]}[]} [o.groups] the figures to draw
   * @param {string} [o.groupKey] which sky culture those figures are, for the cache
   * @param {number} [o.year]
   * @param {function(): number} [o.growth] mark weight relative to the opening size
   * @param {boolean} [o.lines] whether the figures are shown
   * @param {{hip: number, index: number}[]} [o.lodges] the lunar lodges, for their dividers
   * @param {Object[]} [o.edges] the IAU boundary edges, in their own B1875 frame
   * @param {boolean} [o.showBounds] whether those boundaries are shown
   * @param {boolean} [o.showLodges] whether those dividers are shown
   * @param {number} [o.decFloor] how far south this canvas reaches
   */
  constructor(o) {
    super({ properties: { name: 'figures' } });
    this.catalog = o.catalog;
    this.sky = o.sky;
    this.project = o.project;
    this.groups = o.groups || [];
    this._byStar = figuresByStar(this.groups);
    this.groupKey = o.groupKey || 'song';
    this.year = o.year ?? 2026;
    this.growth = o.growth || (() => 1);
    this.lines = o.lines !== false;
    this.lodges = o.lodges || [];
    this.edges = o.edges || [];
    this.showBounds = !!o.showBounds;
    this._boundPaths = null;
    this._boundsFor = null;
    this.showLodges = !!o.showLodges;
    this.decFloor = o.decFloor ?? -55;
    this._lodgePaths = null;
    this._lodgesFor = null;
    this._paths = null;
    this._builtFor = null;
    this.lit = null;

    // Told where the lit figure stands after every frame, or null when none does.
    this.onPlace = null;
    this._toScreen = null;
    this._segments = null;

    this.container = document.createElement('div');
    this.container.className = 'ol-layer cc-figures';
    Object.assign(this.container.style, {
      position: 'absolute',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
    });
    this.canvas = document.createElement('canvas');
    Object.assign(this.canvas.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%' });
    this.container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
  }

  setYear(year) {
    if (year === this.year) return;
    this.year = year;
    this._builtFor = null;
    this._lodgesFor = null;
    this._boundsFor = null;
    this.changed();
  }

  setProject(fn) {
    this.project = fn;
    this.changed();
  }

  /** The figures of a different sky culture, which is a different set of chains. */
  setGroups(groups, key) {
    this.groups = groups || [];
    this._byStar = figuresByStar(this.groups);
    this.groupKey = key;
    this._builtFor = null;
    this.lit = null;
    this.changed();
  }

  /** The figure a star belongs to, or null. */
  figureOf(hip) {
    return this._byStar.get(hip) || null;
  }

  /** The figure whose drawn line passes nearest a pixel, within `reach` of it. */
  figureNear(px, py, reach = 6) {
    if (!this.lines || !this.getVisible() || !this._toScreen) return null;
    this._segments ??= this._segmentsOnScreen();
    let best = null;
    let nearest = reach;
    for (const s of this._segments) {
      const d = distanceToSegment(px, py, s.from, s.to);
      if (d < nearest) {
        nearest = d;
        best = s.group;
      }
    }
    return best;
  }

  /** Draw one figure as the thing being read, whether or not the lines are shown. */
  setLit(group) {
    if (group === this.lit) return;
    this.lit = group;
    this.changed();
  }

  _segmentsOnScreen() {
    const out = [];
    const sky = this.sky(this.year);
    for (const group of this.groups) {
      for (const path of asterismPaths([group], this.catalog, sky)) {
        for (const run of screenRuns(path, this._toScreen)) {
          for (let i = 1; i < run.length; i++) out.push({ group, from: run[i - 1], to: run[i] });
        }
      }
    }
    return out;
  }

  setLines(on) {
    if (on === this.lines) return;
    this.lines = on;
    this.changed();
  }

  setLodges(on) {
    if (on === this.showLodges) return;
    this.showLodges = on;
    this.changed();
  }

  setBounds(on) {
    if (on === this.showBounds) return;
    this.showBounds = on;
    this.changed();
  }

  setDecFloor(dec) {
    if (dec === this.decFloor) return;
    this.decFloor = dec;
    this._lodgesFor = null;
    this._boundsFor = null;
    this.changed();
  }

  render(frameState) {
    const opacity = String(this.getOpacity());
    if (this.container.style.opacity !== opacity) this.container.style.opacity = opacity;

    const [w, h] = frameState.size;
    const dpr = Math.min(frameState.pixelRatio, 2);
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const t = frameState.coordinateToPixelTransform;
    const toScreen = (ra, dec) => {
      const mapXY = this.project(ra, dec);
      if (!mapXY) return null;
      const pt = [mapXY[0], mapXY[1]];
      applyTransform(t, pt);
      return pt;
    };
    this._toScreen = toScreen;
    this._segments = null;
    this.colours = readColours();

    if (this.showBounds && this.edges.length) this._drawBounds(ctx, toScreen);
    if (this.showLodges && this.lodges.length) this._drawLodges(ctx, toScreen);
    if (this.lines && this.groups.length) this._drawFigures(ctx, toScreen);
    const at = this.lit ? this._drawLit(ctx, toScreen) : null;
    if (this.onPlace) this.onPlace(at);
    return this.container;
  }

  _drawFigures(ctx, toScreen) {
    // Key on culture and year: the cultures chain the same stars differently.
    const key = `${this.groupKey}/${this.year}`;
    if (key !== this._builtFor) {
      this._paths = asterismPaths(this.groups, this.catalog, this.sky(this.year));
      this._builtFor = key;
    }

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Below full strength: the figures support the stars and the engraving.
    strokeCased(ctx, this._paths, toScreen, {
      ...this.colours,
      line: this.colours.figure,
      alpha: 0.62,
      width: this.growth(),
    });
    ctx.restore();
  }

  /**
   * The figure being read: its lines, and a ring round each of its stars or a wash under them all.
   * @returns {{stars: number[][], ring: number, lines: number[][][]}|null} its place on screen
   */
  _drawLit(ctx, toScreen) {
    const sky = this.sky(this.year);
    const paths = asterismPaths([this.lit], this.catalog, sky);
    const stars = starsOf(this.lit)
      .map((hip) => this.catalog.byHip.get(hip))
      .filter((i) => i !== undefined)
      .map((i) => toScreen(sky[2 * i], sky[2 * i + 1]))
      .filter((pt) => pt && Number.isFinite(pt[0]) && Number.isFinite(pt[1]));
    if (!stars.length) return null;

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = this.colours.lit;
    const growth = this.growth();
    const { ring, at: ringed } = ringsFor(stars, RING * growth ** 0.65);
    if (!ringed.length) {
      ctx.globalAlpha = 0.34;
      ctx.lineWidth = 2 * RING_MIN + 3;
      ctx.beginPath();
      for (const [x, y] of stars) {
        ctx.moveTo(x, y);
        ctx.lineTo(x, y);
      }
      for (const run of paths.flatMap((path) => screenRuns(path, toScreen))) {
        run.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.lineWidth = 1.6 * Math.sqrt(growth);
    strokePolylines(ctx, paths, toScreen);
    ctx.lineWidth = 1.1 * Math.sqrt(growth);
    ctx.beginPath();
    for (const [x, y] of ringed) {
      ctx.moveTo(x + ring, y);
      ctx.arc(x, y, ring, 0, Math.PI * 2);
    }
    ctx.stroke();
    ctx.restore();

    const lines = paths
      .flatMap((path) => screenRuns(path, toScreen))
      .flatMap((run) => run.slice(1).map((to, i) => [run[i], to]));
    return { stars, ring, lines };
  }

  /** The 88 IAU boundaries, sampled in their own frame and drawn faintest, under everything. */
  _drawBounds(ctx, toScreen) {
    const key = `${this.year}/${this.decFloor}`;
    if (key !== this._boundsFor) {
      this._boundPaths = boundaryPaths(this.edges, this.year, this.decFloor);
      this._boundsFor = key;
    }
    ctx.save();
    ctx.strokeStyle = this.colours.bound;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = this.growth();
    ctx.setLineDash([2, 3].map((v) => v * this.growth()));
    strokePolylines(ctx, this._boundPaths, toScreen);
    ctx.restore();
  }

  /** The twenty-eight lodge dividers, hairline and dashed, under everything else. */
  _drawLodges(ctx, toScreen) {
    const key = `${this.year}/${this.decFloor}`;
    if (key !== this._lodgesFor) {
      this._lodgePaths = lodgePaths(this.lodges, this.catalog, this.sky(this.year), this.decFloor).map((l) => l.points);
      this._lodgesFor = key;
    }
    ctx.save();
    ctx.strokeStyle = this.colours.lodge;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = this.growth();
    ctx.setLineDash([4, 4].map((v) => v * this.growth()));
    strokePolylines(ctx, this._lodgePaths, toScreen);
    ctx.restore();
  }
}

/**
 * The rings of a lit figure, sized to the room between stars; a knot of stars gets one wash
 * instead. The median nearest-neighbour distance decides, and of a close pair only one is ringed.
 *
 * @param {number[][]} stars where they stand on screen
 * @param {number} full the radius of a ring with room round it
 * @returns {{ring: number, at: number[][]}}
 */
export function ringsFor(stars, full) {
  const gaps = stars
    .map(([x, y], i) => Math.min(...stars.map(([u, v], j) => (i === j ? Infinity : Math.hypot(u - x, v - y)))))
    .sort((a, b) => a - b);
  const room = RING_SHARE * gaps[Math.floor((gaps.length - 1) / 2)];
  if (room < RING_MIN) return { ring: RING_MIN, at: [] };
  const ring = Math.min(full, room);
  const at = [];
  for (const [x, y] of stars) if (at.every(([u, v]) => Math.hypot(u - x, v - y) > 2 * ring)) at.push([x, y]);
  return { ring, at };
}

/** Every star of a figure, by HIP: the ones it lists and the ones its lines join. */
function starsOf(group) {
  return [...new Set([...(group.stars || []), ...(group.lines || []).flat()])];
}

function figuresByStar(groups) {
  const index = new Map();
  for (const group of groups) {
    for (const hip of starsOf(group)) if (!index.has(hip)) index.set(hip, group);
  }
  return index;
}

function distanceToSegment(px, py, [x0, y0], [x1, y1]) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / length2)) : 0;
  return Math.hypot(px - x0 - t * dx, py - y0 - t * dy);
}

function readColours() {
  return {
    figure: token('--accent'),
    lodge: token('--accent-2'),
    bound: token('--hair'),
    lit: token('--spark'),
    rim: token('--rim'),
  };
}
