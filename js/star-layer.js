/** star-layer.js - the modern sky as a canvas layer, redrawn whenever the year moves. */

import { Layer, applyTransform, getWidth } from '../vendor/js/cc-vendor.js';
import { token } from './tokens.js';
import { skyOfDate } from './star-catalog.js';
import { glows, raysOf, starPicture } from './star-glyph.js';
import { glyphSize, zoomScale, starColor, magCutoff, MAG_FAINT } from './magnitude.js';

// Stars are grouped by colour and magnitude so a frame sets its fill style few times. The grouping
// is built once; only each group's radius moves with zoom.
const COLOR_BINS = 12;
const MAG_BINS = 26;
const MAG_BRIGHT = -1.5;

// A group is drawn or left out by its middle magnitude, so its stars reach this far past the limit.
const BIN = (MAG_FAINT - MAG_BRIGHT) / MAG_BINS;

// The edge round a disc: in pixels, and as the most of the disc's radius it may take, or faint
// stars would be all edge.
const RIM = 0.9;
const RIM_SHARE = 0.6;

export class StarCanvasLayer extends Layer {
  /**
   * @param {Object} o
   * @param {import('./star-catalog.js').StarCatalog} o.catalog
   * @param {function(number, number): (number[]|null)} o.project of-date right ascension and
   *        declination to map coordinates; null when off this canvas
   * @param {boolean} [o.wrapX] draw the world repeatedly, for Mercator only
   * @param {boolean} [o.mono] draw every star in one ink, which is the default
   * @param {number} [o.year]
   * @param {function(): number} [o.growth] how much heavier marks are drawn than at opening
   * @param {function(number): Float64Array} [o.sky] the catalogue at a year, shared by layers
   */
  constructor(o) {
    super({ properties: { name: 'stars' } });
    this.catalog = o.catalog;

    // Shared with the figures, which need the same precessed positions in the same frame.
    this.skyOf = o.sky || skyOfDate(o.catalog);
    this.project = o.project;
    this.wrapX = !!o.wrapX;
    this.mono = o.mono !== false;
    this.year = o.year ?? 2026;
    this.growth = o.growth || (() => 1);

    // The default limit puts the modern count nearest the engraver's own.
    this.magLimit = o.magLimit ?? 5.0;

    this.container = document.createElement('div');
    this.container.className = 'ol-layer cc-stars';
    Object.assign(this.container.style, {
      position: 'absolute',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
    });
    this.canvas = document.createElement('canvas');
    Object.assign(this.canvas.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      width: '100%',
      height: '100%',
    });
    this.container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');

    this._sky = null;
    this._xy = new Float64Array(2 * this.catalog.n);
    this._drawn = [];
    this._lastCount = 0;
    this._buildGroups();
    this._recompute();
  }

  // ---- Grouping ----

  _buildGroups() {
    const cat = this.catalog;
    const key = new Int32Array(cat.n);
    for (let i = 0; i < cat.n; i++) {
      const ci = cat.ci[i];
      const t = Number.isNaN(ci) ? 0.5 : Math.max(0, Math.min(1, (ci + 0.35) / 2.35));
      const cbin = Math.min(COLOR_BINS - 1, Math.floor(t * COLOR_BINS));
      const u = (MAG_FAINT - Math.max(MAG_BRIGHT, Math.min(MAG_FAINT, cat.mag[i]))) / (MAG_FAINT - MAG_BRIGHT);
      const mbin = Math.min(MAG_BINS - 1, Math.floor(u * MAG_BINS));
      key[i] = cbin * MAG_BINS + mbin;
    }
    const total = COLOR_BINS * MAG_BINS;
    const counts = new Int32Array(total);
    for (let i = 0; i < cat.n; i++) counts[key[i]]++;
    const starts = new Int32Array(total + 1);
    for (let b = 0; b < total; b++) starts[b + 1] = starts[b] + counts[b];
    const cursor = starts.slice(0, total);
    const order = new Int32Array(cat.n);
    for (let i = 0; i < cat.n; i++) order[cursor[key[i]]++] = i;

    this._groups = [];
    for (let b = 0; b < total; b++) {
      if (starts[b + 1] === starts[b]) continue;
      const cbin = Math.floor(b / MAG_BINS);
      const mbin = b % MAG_BINS;
      const ciRep = ((cbin + 0.5) / COLOR_BINS) * 2.35 - 0.35;
      const magRep = MAG_FAINT - ((mbin + 0.5) / MAG_BINS) * (MAG_FAINT - MAG_BRIGHT);
      this._groups.push({ from: starts[b], to: starts[b + 1], ciRep, magRep });
    }
    this._order = order;
    for (const g of this._groups) g.color = starColor(g.ciRep);
  }

  // ---- State ----

  setYear(year) {
    if (year === this.year) return;
    this.year = year;
    this._recompute();
    this.changed();
  }

  setProject(fn, opts = {}) {
    this.project = fn;
    if ('wrapX' in opts) this.wrapX = !!opts.wrapX;
    this._reproject();
    this.changed();
  }

  setMagLimit(mag) {
    if (mag === this.magLimit) return;
    const wider = mag > this.magLimit;
    this.magLimit = mag;
    if (wider) this._reproject();
    this.changed();
  }

  setMono(mono) {
    if (mono === this.mono) return;
    this.mono = mono;
    this.changed();
  }

  /** Precess the whole catalogue, then project it. */
  _recompute() {
    this._sky = this.skyOf(this.year);
    this._reproject();
  }

  _reproject() {
    const n = this.catalog.n;
    for (let i = 0; i < n; i++) {
      const p = this.catalog.mag[i] > this.magLimit + BIN ? null : this.project(this._sky[2 * i], this._sky[2 * i + 1]);
      if (p) {
        this._xy[2 * i] = p[0];
        this._xy[2 * i + 1] = p[1];
      } else {
        // NaN: it propagates through the pixel transform and is
        // caught by one comparison in the draw loop.
        this._xy[2 * i] = NaN;
        this._xy[2 * i + 1] = NaN;
      }
    }
  }

  /**
   * The of-date sky position of a star. Do not name it skyOf: the instance property of that name
   * would shadow it.
   */
  positionOf(i) {
    return { ra: this._sky[2 * i], dec: this._sky[2 * i + 1] };
  }

  get drawnCount() {
    return this._lastCount;
  }

  // ---- Rendering ----

  render(frameState) {
    // A custom layer draws into its own element, so apply the layer's opacity here.
    const opacity = String(this.getOpacity());
    if (this.container.style.opacity !== opacity) this.container.style.opacity = opacity;

    const [w, h] = frameState.size;

    // Cap the backing store at twice CSS size: more costs compositor time on phones.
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

    const growth = this.growth();
    const scale = zoomScale(frameState.viewState.zoom ?? 3, frameState.size, growth);
    const cutoff = Math.min(this.magLimit, magCutoff(frameState.viewState.zoom ?? 3));
    const t = frameState.coordinateToPixelTransform;
    const offsets = this.wrapX ? worldOffsets(frameState) : [0];

    // Over a bright page a star's own colour would be lost, and there the stylesheet names one ink.
    const paper = token('--star-ink');
    const ink = paper || (this.mono ? token('--star') : null);
    const rim = token('--rim');
    ctx.strokeStyle = rim;
    const pt = [0, 0];
    this._drawn.length = 0;
    let drawn = 0;

    for (const g of this._groups) {
      if (g.magRep > cutoff) continue;
      const { r, alpha } = glyphSize(g.magRep, scale, growth);
      ctx.fillStyle = ink ?? g.color;
      ctx.lineWidth = 2 * Math.min(RIM, RIM_SHARE * r);
      ctx.globalAlpha = alpha;

      // Dark ink on a pale page is print, and print does not glow.
      const kind = { radius: r, mag: g.magRep, colour: ink ?? g.color, rim, dpr };
      const picture = paper || !glows(r) ? null : starPicture(kind);
      const rayed = picture && raysOf(g.magRep, r);
      const reach = picture?.reach ?? r;
      ctx.beginPath();
      let any = false;
      for (const dx of offsets) {
        for (let k = g.from; k < g.to; k++) {
          const i = this._order[k];
          const x = this._xy[2 * i];
          if (x !== x) continue;
          pt[0] = x + dx;
          pt[1] = this._xy[2 * i + 1];
          applyTransform(t, pt);
          if (pt[0] < -reach || pt[1] < -reach || pt[0] > w + reach || pt[1] > h + reach) continue;
          const image = rayed ? starPicture({ ...kind, star: i }).image : picture?.image;
          if (image) ctx.drawImage(image, pt[0] - reach, pt[1] - reach, 2 * reach, 2 * reach);
          else {
            ctx.moveTo(pt[0] + r, pt[1]);
            ctx.arc(pt[0], pt[1], r, 0, Math.PI * 2);
          }
          this._drawn.push(i, pt[0], pt[1], r);
          any = true;
          drawn++;
        }
      }
      if (!any || picture) continue;
      ctx.stroke();
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    this._lastCount = drawn;
    return this.container;
  }

  /**
   * The nearest star drawn in the last frame, within a pixel tolerance.
   * @returns {{index: number, x: number, y: number, distance: number}|null}
   */
  hitTest(px, py, tolerance = 8) {
    let best = null;
    const d = this._drawn;
    for (let k = 0; k < d.length; k += 4) {
      const dx = d[k + 1] - px;
      const dy = d[k + 2] - py;
      const dist = Math.hypot(dx, dy);
      const reach = Math.max(tolerance, d[k + 3] + 3);
      if (dist <= reach && (!best || dist < best.distance)) {
        best = { index: d[k], x: d[k + 1], y: d[k + 2], distance: dist };
      }
    }
    return best;
  }
}

/** The world copies a Mercator viewport actually touches, so the sky repeats east and west. */
function worldOffsets(frameState) {
  const projExtent = frameState.viewState.projection.getExtent();
  if (!projExtent) return [0];
  const worldWidth = getWidth(projExtent);
  const [x0, , x1] = frameState.extent;
  const out = [];
  for (let k = Math.floor(x0 / worldWidth); k * worldWidth <= x1; k++) out.push(k * worldWidth);
  return out.length ? out : [0];
}
