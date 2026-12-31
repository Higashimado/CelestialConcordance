/** table-layer.js - what is under the chart: the page, and the ground of the sheet being read. */

import { Layer, applyTransform } from '../vendor/js/cc-vendor.js';
import { maskRing } from './chart-mask.js';
import { dialRoom } from './desk.js';
import { drawSea } from './sea-chart.js';
import { token } from './tokens.js';

// How much deeper the ground is inside the edge of a chart than outside it.
const SHADE = 0.55;

// The plane of a round chart is carried past its edge as faint hours and rings every thirty
// degrees. alpha is two hex digits; reach is in radii of the chart.
const BEYOND = { alpha: '30', reach: 1.45 };

// How strongly the sea is drawn.
const SEA = 0.9;

// How far a canvas that repeats is drawn to either side, in quarter turns of the sky.
const REPEATS = 24;

/**
 * The edge of the sky a canvas holds, in map coordinates.
 *
 * @param {import('./modes.js').Mode} mode any canvas but the chart's own
 * @returns {number[][]}
 */
export function skyOutline(mode) {
  const [floor, ceiling] = mode.decLimits;
  const middle = mode.params?.lon0 ?? 0;
  if (!mode.wrapX) return maskRing(floor, ceiling, middle).map(([lon, lat]) => mode.place(lon, lat));
  const [x, low] = mode.place(middle, floor);
  const [, high] = mode.place(middle, ceiling);
  const far = REPEATS * Math.abs(mode.place(middle + 90, floor)[0] - x);
  return [
    [x - far, low],
    [x + far, low],
    [x + far, high],
    [x - far, high],
  ];
}

/**
 * @typedef {Object} Sheet
 * @property {number[][]} outline the edge of what is being read, in map coordinates
 * @property {{at: number[], radius: number}|null} disc the round chart on it, when it has one
 * @property {'chart'|'sky'} kind
 * @property {number[]|null} spokes where the hours run to, as map coordinates, for a disc whose
 *        sky has been measured
 */
export class TableLayer extends Layer {
  constructor() {
    super({ properties: { name: 'table' } });

    // function(): Sheet, set before the layer is given to a map.
    this.sheet = null;

    // Keep the div: a bare canvas would be taken over by the chart's own layer, which paints into
    // a same-sized canvas before it, and would lose its blend mode.
    this.container = document.createElement('div');
    this.container.className = 'ol-layer cc-table';
    this.canvas = document.createElement('canvas');
    for (const el of [this.container, this.canvas]) {
      Object.assign(el.style, { position: 'absolute', width: '100%', height: '100%', pointerEvents: 'none' });
    }
    this.container.append(this.canvas);
    this.ctx = this.canvas.getContext('2d');

    // The sea stands still while the chart moves, so draw it once per page. Once turned it is
    // drawn large enough to reach the corners at any angle.
    this.sea = document.createElement('canvas');
    this.drawn = null;
    this.turned = false;
  }

  /**
   * Lay the sea on the page while the chart is still loading. The map takes the same element over.
   *
   * @param {HTMLElement} host where the map is going to be
   */
  spread(host) {
    const [w, h] = [host.clientWidth, host.clientHeight];
    if (!w || !h) return;
    this._ground(w, h, this._clean(w, h, window.devicePixelRatio), 0);
    host.append(this.container);
  }

  /** An empty canvas of this size, and how many of its pixels go to one of the page's. */
  _clean(w, h, pixelRatio) {
    const { ctx, canvas } = this;
    const dpr = Math.min(pixelRatio, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return dpr;
  }

  render(frameState) {
    const { ctx } = this;
    const [w, h] = frameState.size;
    const dpr = this._clean(w, h, frameState.pixelRatio);

    const toScreen = ([x, y]) => applyTransform(frameState.coordinateToPixelTransform, [x, y]);
    const { outline, disc, kind, spokes } = this.sheet();
    const edge = new Path2D();
    this._ground(w, h, dpr, frameState.viewState.rotation);
    if (disc) {
      const at = toScreen(disc.at);
      const radius = disc.radius / frameState.viewState.resolution;
      edge.arc(at[0], at[1], radius, 0, 2 * Math.PI);
      const ring = new Path2D();
      ring.arc(at[0], at[1], radius + (spokes ? dialRoom(w) : 0), 0, 2 * Math.PI);
      this._clear(ring);
      if (spokes) this._beyond(at, radius, spokes.map(toScreen), w);
    } else {
      for (const point of outline) edge.lineTo(...toScreen(point));
      edge.closePath();
      this._clear(edge);
    }

    ctx.globalAlpha = kind === 'sky' ? 1 : SHADE;
    ctx.fillStyle = token(kind === 'sky' ? '--vault' : '--stone');
    ctx.fill(edge);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
    ctx.strokeStyle = token('--hair', document.body);
    ctx.stroke(edge);
    return this.container;
  }

  /** The sea, over the whole page and turned about its middle. */
  _ground(w, h, dpr, rotation) {
    const { ctx, sea } = this;
    this.turned ||= rotation !== 0;

    // By whole pixels on every side, so that the sea is as sharp as when it was the page's size.
    const reach = this.turned ? Math.hypot(w, h) : 0;
    const [mx, my] = [w, h].map((side) => Math.max(0, Math.ceil((reach - side) / 2)));
    const [wide, high] = [w + 2 * mx, h + 2 * my];
    const wanted = [wide, high, dpr].join(' ');
    if (this.drawn !== wanted) {
      this.drawn = wanted;
      sea.width = Math.round(wide * dpr);
      sea.height = Math.round(high * dpr);
      const on = sea.getContext('2d');
      on.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawSea(on, wide, high, { ink: token('--hair', document.body), page: [w, h] });
    }
    ctx.save();
    if (rotation) {
      ctx.translate(w / 2, h / 2);
      ctx.rotate(rotation);
      ctx.translate(-w / 2, -h / 2);
    }
    ctx.globalAlpha = SEA;
    ctx.drawImage(sea, -mx, -my, wide, high);
    ctx.restore();
  }

  /** Nothing of the page shows through what is being read. */
  _clear(path) {
    this.ctx.globalCompositeOperation = 'destination-out';
    this.ctx.fillStyle = 'black';
    this.ctx.fill(path);
    this.ctx.globalCompositeOperation = 'source-over';
  }

  /** The hours and the rings of a round chart, past its edge and fading. */
  _beyond([x, y], radius, spokes, width) {
    const { ctx } = this;
    const from = radius + dialRoom(width);
    const to = radius * BEYOND.reach;
    if (to <= from) return;
    const colour = token('--hair', document.body);
    const fade = ctx.createRadialGradient(x, y, from, x, y, to);
    fade.addColorStop(0, colour + BEYOND.alpha);
    fade.addColorStop(1, colour + '00');
    ctx.strokeStyle = fade;
    ctx.lineWidth = 1;
    ctx.beginPath();
    let step = 0;
    for (const [sx, sy] of spokes) {
      step = Math.hypot(sx - x, sy - y);
      const [ux, uy] = [(sx - x) / step, (sy - y) / step];
      ctx.moveTo(x + ux * from, y + uy * from);
      ctx.lineTo(x + ux * to, y + uy * to);
    }
    for (let r = Math.ceil(from / step) * step; r < to; r += step) {
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, 2 * Math.PI);
    }
    ctx.stroke();
  }
}
