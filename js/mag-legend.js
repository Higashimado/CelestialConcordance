/** mag-legend.js - the key to the dot sizes, drawn by the same function that draws the stars. */

import { canvasFont, token } from './tokens.js';
import { glyphSize, zoomScale, starColor } from './magnitude.js';

// The magnitudes the key names, down to the star layer's default limit.
const STOPS = [0, 1, 2, 3, 4, 5];

const PITCH = 22;
const HEIGHT = 34;
const PAD = 8;

// The figures are digits only, so they may sit at the Latin floor.
function figureFont() {
  return canvasFont('--fs-micro', '11px');
}

/**
 * A key in the corner of the map, drawn with glyphSize and starColor so that it cannot disagree
 * with the stars.
 */
export class MagnitudeLegend {
  /**
   * @param {HTMLElement} host the map field, which the block is positioned inside
   * @param {Object} [o]
   * @param {boolean} [o.mono]
   */
  constructor(host, o = {}) {
    this.mono = !!o.mono;
    this.zoom = 3;
    this.growth = 1;

    this.el = document.createElement('div');
    this.el.className = 'mag-legend';

    // The caption is a DOM element: it can be Chinese, so the stylesheet holds its size floor.
    this.title = document.createElement('span');
    this.title.className = 'mag-legend-title';
    this.title.textContent = o.title || '';
    this.canvas = document.createElement('canvas');
    this.el.append(this.title, this.canvas);
    this.ctx = this.canvas.getContext('2d');
    host.appendChild(this.el);
  }

  setTitle(text) {
    this.title.textContent = text;
  }

  setVisible(on) {
    this.el.hidden = !on;
    if (on) this.draw();
  }

  setMono(mono) {
    this.mono = mono;
    this.draw();
  }

  /**
   * Redraw only when the zoom has changed. The discs stay at the opening size: grown with the
   * chart they would run into one another.
   */
  setZoom(zoom, growth = 1) {
    const rounded = Math.round(zoom * 4) / 4;
    if (rounded === this.zoom) return;
    this.zoom = rounded;
    this.growth = growth;
    this.draw();
  }

  draw() {
    if (this.el.hidden) return;
    const width = PAD * 2 + PITCH * (STOPS.length - 1) + 20;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(HEIGHT * dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${HEIGHT}px`;

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, HEIGHT);

    const scale = zoomScale(this.zoom, [innerWidth, innerHeight], this.growth);
    const colour = starColor(0.55, this.mono ? token('--star', document.body) : null);
    const y = 12;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < STOPS.length; i++) {
      const x = PAD + 10 + i * PITCH;
      const { r, alpha } = glyphSize(STOPS[i], scale);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.font = figureFont();
      ctx.fillStyle = token('--field-ink', document.body);
      ctx.fillText(String(STOPS[i]), x, y + 14);
    }
  }
}
