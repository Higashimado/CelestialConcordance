/** graticule-layer.js - the coordinate grid as a canvas layer. */

import { Layer, applyTransform } from '../vendor/js/cc-vendor.js';
import { token } from './tokens.js';
import { graticuleLines, paintGraticule, stepsForZoom } from './graticule.js';

/** The grid as a canvas layer, redrawn when the year or the canvas changes. */
export class GraticuleCanvasLayer extends Layer {
  /**
   * @param {Object} o
   * @param {function(number, number): (number[]|null)} o.project longitude and latitude in
   *        the frame below to map coordinates
   * @param {number} o.decFloor
   * @param {number} [o.year]
   * @param {boolean} [o.ecliptic]
   * @param {string} [o.frame] which pole the chart is drawn about
   */
  constructor(o) {
    super({ properties: { name: 'graticule' } });
    this.project = o.project;
    this.decFloor = o.decFloor;
    this.year = o.year ?? 2026;
    this.ecliptic = o.ecliptic !== false;
    this.frame = o.frame;
    this._lines = null;
    this._builtFor = null;

    this.container = document.createElement('div');
    this.container.className = 'ol-layer cc-graticule';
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
    this.changed();
  }

  /** @param {boolean} [ringed] whether this canvas has a ring of hours round it */
  setProject(fn, decFloor, ringed = false) {
    this.project = fn;
    this.ringed = ringed;
    if (decFloor !== undefined) this.decFloor = decFloor;
    this._builtFor = null;
    this.changed();
  }

  setEcliptic(on) {
    if (on === this.ecliptic) return;
    this.ecliptic = on;
    this._builtFor = null;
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

    const zoom = frameState.viewState.zoom ?? 3;
    const { raStep, decStep } = stepsForZoom(zoom);
    const key = `${this.year}/${raStep}/${decStep}/${this.decFloor}/${this.ecliptic}/${this.frame}`;
    if (key !== this._builtFor) {
      this._lines = graticuleLines({
        year: this.year,
        raStep,
        decStep,
        decFloor: this.decFloor,
        ecliptic: this.ecliptic,
        frame: this.frame,
      });
      this._builtFor = key;
    }

    const t = frameState.coordinateToPixelTransform;
    const toScreen = (lon, lat) => {
      const mapXY = this.project(lon, lat);
      if (!mapXY) return null;
      const pt = [mapXY[0], mapXY[1]];
      applyTransform(t, pt);
      return pt;
    };

    paintGraticule(ctx, {
      lines: this._lines,
      toScreen,
      size: [w, h],
      colours: readColours(),
      ringed: this.ringed,
      frame: this.frame,
    });
    return this.container;
  }
}

function readColours() {
  return {
    grid: token('--hair'),
    mark: token('--accent-2'),
    ink: token('--field-ink'),
    ground: token('--field'),
  };
}
