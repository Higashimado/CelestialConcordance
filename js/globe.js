/** globe.js - the celestial globe in the corner: which part of the sky each chart draws. */

import { pick, t, subscribe as onLocale } from './i18n.js';
import { ECLIPTIC, fromFrame } from './sky-frame.js';
import { positionsForYear } from './star-catalog.js';
import { token } from './tokens.js';

const DEG = Math.PI / 180;

// The faintest star drawn, and the year the ranges are stated in.
const MAG_LIMIT = 2.6;
const RANGE_YEAR = 2000;

// A range wider than this is a planisphere, and is faced this far inside its rim.
const RIM_DEG = 80;
const RIM_INSET = 40;

// The Milky Way's light on a grid from right ascension zero and the north pole, drawn as a flat
// tint with an edge for each level passed.
const MILKY = { url: 'data/sky/milky-way.webp', levels: [0.27, 0.46], tint: 0.2, edge: 0.03 };

// The shade over the sky the chart in hand does not reach, and the spacing of its hatch in pixels.
const OUTSIDE = 0.6;
const HATCH = 4;

// Room round the globe for the ring it is hung in, in pixels.
const RING = 5;

// Pixels within which the pointer is on a rim, and the turn of one arrow key in degrees.
const RIM_REACH = 5;
const STEP = 12;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---- Geometry ----

/**
 * The part of the sky a chart draws, as a circle on the sphere.
 *
 * @param {Object} chart a catalogue row
 * @returns {{ra: number, dec: number, radius: number}|null} degrees, or null when no row says
 */
export function rangeOf(chart) {
  if (chart.footprint) return { ...chart.footprint };
  const radius = chart.rim?.radius ?? chart.reachDeg;
  if (!radius) return null;
  const pole = chart.rim?.pole === 'south' ? -90 : 90;
  const [ra, dec] = chart.frame === ECLIPTIC ? fromFrame(0, pole, RANGE_YEAR, ECLIPTIC) : [0, pole];
  return { ra, dec, radius };
}

/**
 * A point of the sky on a globe of radius one, x to the right and y up.
 *
 * @param {{ra: number, dec: number, chirality: number}} view the point faced, and +1 for the
 *        sphere from outside or -1 for the sky from beneath, as the chart in hand is drawn
 * @returns {number[]} x, y and the height towards the reader, negative on the far side
 */
export function onGlobe(ra, dec, view) {
  const dl = (ra - view.ra) * DEG;
  const [s, c] = [Math.sin(dec * DEG), Math.cos(dec * DEG)];
  const [s0, c0] = [Math.sin(view.dec * DEG), Math.cos(view.dec * DEG)];
  return [view.chirality * c * Math.sin(dl), c0 * s - s0 * c * Math.cos(dl), s0 * s + c0 * c * Math.cos(dl)];
}

/** The sky under a point of the disc, or null outside it. */
export function underGlobe(x, y, view) {
  const rho = Math.hypot(x, y);
  if (rho > 1) return null;
  const z = Math.sqrt(1 - rho * rho);
  const [s0, c0] = [Math.sin(view.dec * DEG), Math.cos(view.dec * DEG)];
  const dec = Math.asin(clamp(y * c0 + z * s0, -1, 1)) / DEG;
  const ra = view.ra + Math.atan2(x * view.chirality, z * c0 - y * s0) / DEG;
  return [((ra % 360) + 360) % 360, dec];
}

export function separation(ra1, dec1, ra2, dec2) {
  const cos =
    Math.sin(dec1 * DEG) * Math.sin(dec2 * DEG) +
    Math.cos(dec1 * DEG) * Math.cos(dec2 * DEG) * Math.cos((ra1 - ra2) * DEG);
  return Math.acos(clamp(cos, -1, 1)) / DEG;
}

/** A range's edge as a closed polyline of [ra, dec]. */
export function rimOf({ ra, dec, radius }) {
  const steps = 120;
  const [sd, cd] = [Math.sin(dec * DEG), Math.cos(dec * DEG)];
  const [sr, cr] = [Math.sin(radius * DEG), Math.cos(radius * DEG)];
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = (i / steps) * 2 * Math.PI;
    const s = clamp(sd * cr + cd * sr * Math.cos(a), -1, 1);
    const dl = Math.atan2(Math.sin(a) * sr, cr * cd - sr * sd * Math.cos(a));
    return [ra + dl / DEG, Math.asin(s) / DEG];
  });
}

/** The globe's own net, a line every thirty degrees. */
export function netOf() {
  const run = (from, to, at) => Array.from({ length: (to - from) / 3 + 1 }, (_, k) => at(from + 3 * k));
  const out = [];
  for (let ra = 0; ra < 360; ra += 30) out.push(run(-90, 90, (dec) => [ra, dec]));
  for (let dec = -60; dec <= 60; dec += 30) out.push(run(0, 360, (ra) => [ra, dec]));
  return out;
}

const NET = netOf();

/**
 * The light at a place, from the four cells round it.
 *
 * @param {{width: number, height: number, cells: ArrayLike<number>}} light rows from the north
 *        pole down, each from right ascension zero, from 0 to 255
 * @returns {number} from 0 to 1
 */
export function lightAt({ width, height, cells }, ra, dec) {
  const u = (ra / 360) * width - 0.5;
  const v = clamp(((90 - dec) / 180) * height - 0.5, 0, height - 1);
  const [i, j] = [Math.floor(u), Math.min(height - 2, Math.floor(v))];
  const [p, q] = [u - i, v - j];
  const at = (di, dj) => cells[(j + dj) * width + ((i + di + width) % width)];
  return ((1 - q) * ((1 - p) * at(0, 0) + p * at(1, 0)) + q * ((1 - p) * at(0, 1) + p * at(1, 1))) / 255;
}

/** Read a grid of light off a grey picture. */
async function readLight(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const { width, height } = image;
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, width, height);
  return { width, height, cells: Uint8Array.from({ length: width * height }, (_, i) => data[4 * i]) };
}

// ---- The Instrument ----

export class Globe {
  /**
   * @param {HTMLElement} host
   * @param {Object} o
   * @param {Object[]} o.charts the catalogue
   * @param {Object} o.current the chart in hand
   * @param {number} o.chirality the way the chart in hand is drawn
   * @param {Object} o.catalog
   * @param {function(string): void} o.onOpen given the id of a chart chosen on the globe
   */
  constructor(host, o) {
    this.host = host;
    this.onOpen = o.onOpen;
    this.current = o.current;
    this.ranges = o.charts.map((chart) => ({ chart, range: rangeOf(chart) })).filter((r) => r.range);
    this.rims = distinctRims(this.ranges);
    this.mine = rangeOf(o.current);
    this.set = o.current.id.startsWith('iau-') ? 'iau-' : 'bayer-';
    this.stars = brightStars(o.catalog);
    this.view = { ...facing(this.mine), chirality: o.chirality };
    this.window = null;
    this.held = null;

    this.canvas = document.createElement('canvas');
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'img');
    this.name = document.createElement('div');
    this.name.className = 'globe-name';
    this.name.setAttribute('role', 'status');
    host.prepend(this.canvas, this.name);
    this.ctx = this.canvas.getContext('2d');
    this.haze = document.createElement('canvas');
    this.light = null;
    readLight(MILKY.url).then(
      (light) => {
        this.light = light;
        this.draw();
      },
      (e) => console.warn('[globe]', e)
    );

    this._bind();
    const relabel = () => this.canvas.setAttribute('aria-label', t('globe.label'));
    relabel();
    onLocale(relabel);
    new ResizeObserver(() => this.draw()).observe(this.canvas);
    this.draw();
  }

  /**
   * Show which part of the sky the map holds, and turn towards it when it has gone round.
   *
   * @param {number[]|null} centre [ra, dec] at the middle of the map
   * @param {(number[]|null)[]} outline the same along its edges
   */
  follow(centre, outline) {
    this.window = outline.filter(Boolean).length > outline.length * 0.8 ? outline : null;
    if (centre && this.window && separation(...centre, this.view.ra, this.view.dec) > 50) {
      this.view = { ...this.view, ra: centre[0], dec: clamp(centre[1], -80, 80) };
    }
    this.draw();
  }

  // ---- Interaction ----

  _bind() {
    const el = this.canvas;
    let from = null;
    let moved = false;
    el.addEventListener('pointerdown', (ev) => {
      el.setPointerCapture(ev.pointerId);
      from = [ev.clientX, ev.clientY];
      moved = false;
    });
    el.addEventListener('pointermove', (ev) => {
      if (!from) return this._hold(this._at(...this._local(ev)));
      const by = [ev.clientX - from[0], ev.clientY - from[1]];
      if (!moved && Math.hypot(...by) < 4) return undefined;
      moved = true;
      from = [ev.clientX, ev.clientY];
      const perPixel = 1 / DEG / this.radius;
      return this._turn(-by[0] * perPixel * this.view.chirality, by[1] * perPixel);
    });
    el.addEventListener('pointerup', (ev) => {
      from = null;
      if (moved) return;
      const hit = this._at(...this._local(ev));

      // A finger cannot hover, so its first tap names the chart and its second opens it.
      if (ev.pointerType === 'touch' && hit?.chart.id !== this.held?.chart.id) {
        this._hold(hit);
        return;
      }
      if (hit && hit.chart.id !== this.current.id) this.onOpen(hit.chart.id);
    });
    el.addEventListener('pointercancel', () => (from = null));
    el.addEventListener('pointerleave', (ev) => {
      if (ev.pointerType !== 'touch') this._hold(null);
    });
    el.addEventListener('blur', () => this._hold(null));
    el.addEventListener('keydown', (ev) => {
      const by = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP] }[ev.key];
      if (by) {
        ev.preventDefault();
        this._turn(by[0] * this.view.chirality, by[1]);
        this._hold(this._at(0, 0));
      } else if (ev.key === 'Enter' && this.held && this.held.chart.id !== this.current.id) {
        this.onOpen(this.held.chart.id);
      }
    });
  }

  _local(ev) {
    const box = this.canvas.getBoundingClientRect();
    return [
      (ev.clientX - box.left - box.width / 2) / this.radius,
      -(ev.clientY - box.top - box.height / 2) / this.radius,
    ];
  }

  _turn(dRa, dDec) {
    const { view } = this;
    this.view = { ...view, ra: (view.ra + dRa + 360) % 360, dec: clamp(view.dec + dDec, -89, 89) };
    this.draw();
  }

  /** The chart whose range is under a point: a rim the point is on, else the nearest patch. */
  _at(x, y) {
    const sky = underGlobe(x, y, this.view);
    if (!sky) return null;
    const away = ({ range }) => separation(...sky, range.ra, range.dec);
    const reach = RIM_REACH / this.radius / DEG;
    const rims = this.ranges.filter((r) => r.range.radius > RIM_DEG && Math.abs(away(r) - r.range.radius) < reach);
    if (rims.length) return rims.find((r) => r.chart.id === this.current.id) ?? rims[0];
    const patches = this.ranges.filter((r) => r.range.radius <= RIM_DEG && away(r) < r.range.radius);
    const mine = patches.filter((r) => r.chart.id.startsWith(this.set));
    return (mine.length ? mine : patches).sort((a, b) => away(a) - away(b))[0] ?? null;
  }

  _hold(hit) {
    if (hit?.chart.id === this.held?.chart.id) return;
    this.held = hit;
    this.name.textContent = hit ? pick(hit.chart.title) || hit.chart.id : '';
    this.canvas.style.cursor = hit ? 'pointer' : '';
    this.draw();
  }

  // ---- Drawing ----

  draw() {
    const { ctx, canvas } = this;
    const size = canvas.clientWidth;
    if (!size) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    this.radius = size / 2 - RING - 1;
    ctx.setTransform(dpr, 0, 0, dpr, (size / 2) * dpr, (size / 2) * dpr);
    const R = this.radius;
    const ring = (r) => {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, 2 * Math.PI);
    };

    const ink = (name) => token(name, this.host);

    ring(R);
    ctx.fillStyle = ink('--ground-2');
    ctx.fill();
    this._haze(size, dpr, ink('--ink'));
    ctx.lineWidth = 1;
    this._lines(NET, ink('--hair-2'), 0.75);
    ctx.fillStyle = ink('--ink');
    for (const [ra, dec, mag] of this.stars) {
      const [x, y, z] = onGlobe(ra, dec, this.view);
      if (z < 0) continue;
      ctx.beginPath();
      ctx.arc(x * R, -y * R, 0.6 + (MAG_LIMIT - mag) * 0.32, 0, 2 * Math.PI);
      ctx.fill();
    }

    this._lines(this.rims.map(rimOf), ink('--ink-3'), 0.75);
    if (this.held) this._range(this.held.range, ink('--accent'), 1.5);
    if (this.mine) this._mine(ink);
    if (this.window) {
      ctx.setLineDash([3, 3]);
      this._lines([[...this.window, this.window[0]]], ink('--ink'));
      ctx.setLineDash([]);
    }

    this._horizon(ink);
  }

  /** The limb, and the ring the globe is hung in. */
  _horizon(ink) {
    const { ctx, radius: R } = this;
    ctx.strokeStyle = ink('--hair');
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, 2 * Math.PI);
    ctx.moveTo(R + RING - 0.5, 0);
    ctx.arc(0, 0, R + RING - 0.5, 0, 2 * Math.PI);
    ctx.stroke();
  }

  /** The Milky Way on the near side, worked out a pixel at a time from the grid of its light. */
  _haze(size, dpr, colour) {
    if (!this.light) return;
    const { haze, light } = this;
    const side = Math.round(size * dpr);
    haze.width = haze.height = side;
    const on = haze.getContext('2d');
    const image = on.createImageData(side, side);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
    for (let j = 0; j < side; j++) {
      for (let i = 0; i < side; i++) {
        const x = ((i + 0.5) / dpr - size / 2) / this.radius;
        const y = (size / 2 - (j + 0.5) / dpr) / this.radius;
        const sky = underGlobe(x, y, this.view);
        if (!sky) continue;
        const lit = lightAt(light, ...sky);
        const passed = MILKY.levels.reduce((sum, level) => sum + clamp((lit - level) / MILKY.edge + 0.5, 0, 1), 0);
        if (passed) image.data.set([r, g, b, 255 * MILKY.tint * passed], 4 * (j * side + i));
      }
    }
    on.putImageData(image, 0, 0);
    this.ctx.drawImage(haze, -size / 2, -size / 2, size, size);
  }

  /** The chart in hand: its rim, with the sky it does not reach put in the shade. */
  _mine(ink) {
    const { ctx, radius: R, view, mine } = this;
    const near = rimOf(mine).some(([ra, dec]) => onGlobe(ra, dec, view)[2] >= 0);
    if (near) this._trace(mine);
    else ctx.beginPath();

    // What a wide range leaves out is itself a circle. With the whole rim round the back, the
    // near side is all in the range or all out of it.
    if (near ? mine.radius <= 90 : separation(view.ra, view.dec, mine.ra, mine.dec) > mine.radius) {
      ctx.moveTo(R, 0);
      ctx.arc(0, 0, R, 0, 2 * Math.PI);
    }
    ctx.globalAlpha = OUTSIDE;
    ctx.fillStyle = ink('--rim');
    ctx.fill('evenodd');
    ctx.globalAlpha = 1;
    if (isWide(mine)) this._hatch(ink('--ink-3'));
    this._lines([rimOf(this.mine)], ink('--spark'), 1.8);
  }

  /** Rule the path in hand with slanting lines, which is how a map marks what it leaves out. */
  _hatch(colour) {
    const { ctx, radius: R } = this;
    ctx.save();
    ctx.clip('evenodd');
    ctx.beginPath();
    for (let x = -2 * R; x < 2 * R; x += HATCH * Math.SQRT2) {
      ctx.moveTo(x - R, R);
      ctx.lineTo(x + R, -R);
    }
    ctx.strokeStyle = colour;
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.restore();
  }

  /** Outline a range, and wash the part of the sky inside it. */
  _range(range, colour, width) {
    const { ctx } = this;
    this._trace(range);
    if (range.radius > 90) {
      ctx.moveTo(this.radius, 0);
      ctx.arc(0, 0, this.radius, 0, 2 * Math.PI);
    }
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = colour;
    ctx.fill('evenodd');
    ctx.globalAlpha = 1;
    this._lines([rimOf(range)], colour, width);
  }

  /** The near part of a range's rim as a path, closed along the limb where the rim goes round. */
  _trace(range) {
    const { ctx } = this;
    const rim = rimOf(range);
    ctx.beginPath();
    for (const [ra, dec] of rim) {
      const [x, y, z] = onGlobe(ra, dec, this.view);

      // A point round the back stands at the limb, so the near part of the range closes there.
      const r = z < 0 ? this.radius / Math.hypot(x, y) : this.radius;
      ctx.lineTo(x * r, -y * r);
    }
    ctx.closePath();
  }

  /** Stroke the near side of a set of polylines on the sky. */
  _lines(paths, colour, width = 1) {
    const { ctx } = this;
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (const path of paths) {
      let down = false;
      for (const point of path) {
        const [x, y, z] = point ? onGlobe(point[0], point[1], this.view) : [0, 0, -1];
        if (z < 0) down = false;
        else if (down) ctx.lineTo(x * this.radius, -y * this.radius);
        else {
          ctx.moveTo(x * this.radius, -y * this.radius);
          down = true;
        }
      }
    }
    ctx.stroke();
  }
}

/** Whether a chart draws so much of the sky that what it leaves out is the part to point at. */
const isWide = (range) => range.radius >= 90;

/** The planispheres' ranges, each circle once: several charts are drawn to the same one. */
function distinctRims(ranges) {
  const wide = ranges.map((r) => r.range).filter((r) => r.radius > RIM_DEG);
  const circle = ({ dec, radius }) => {
    const north = Math.round(dec > 0 ? radius : 180 - radius);
    return `${north} ${Math.round(Math.abs(dec))}`;
  };
  return [...new Map(wide.map((r) => [circle(r), r])).values()];
}

/** The side of the globe a range is seen best from. */
function facing(range) {
  if (!range) return { ra: 90, dec: 20 };
  if (range.radius <= RIM_DEG) return { ra: range.ra, dec: range.dec };
  return { ra: 90, dec: Math.sign(range.dec) * (90 - range.radius + RIM_INSET) };
}

// Keep a copy: the buffer the layers share is overwritten by whoever asks next.
function brightStars(catalog) {
  const sky = positionsForYear(catalog, RANGE_YEAR);
  const out = [];
  for (let i = 0; i < catalog.n; i++) {
    if (catalog.mag[i] < MAG_LIMIT) out.push([sky[2 * i], sky[2 * i + 1], catalog.mag[i]]);
  }
  return out;
}
