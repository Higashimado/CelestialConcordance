/** figure-hover.js - light the figure under the pointer or the keyboard's reticle, and name it. */

import { NEAT } from './desk.js';
import { getLocale } from './i18n.js';
import { figureName } from './sky-names.js';

// How far from the reticle a star may be, in pixels. Wider than a pointer's reach: the keyboard
// moves the map in steps and cannot be placed on a star.
const RETICLE_REACH = 36;

// Distance kept between the name and the edge of the field, in pixels.
const EDGE = NEAT + 8;

// Between the name and the ring round the star it stands by, in pixels.
const GAP = 5;

// What it is worth going out of the way, in pixels, for the name not to cover these.
const COVERS = { star: 400, line: 100 };

/**
 * @typedef {Object} Pick
 * @property {number|null} star the catalogue row, or null when only a line was met
 * @property {Object|null} group the figure
 */
export class FigureHover {
  /**
   * @param {Object} o
   * @param {Object} o.map
   * @param {HTMLElement} o.host the map field, which the name and the reticle sit in
   * @param {import('./star-layer.js').StarCanvasLayer} o.stars
   * @param {import('./figure-layer.js').FigureCanvasLayer} o.figures
   * @param {import('./star-catalog.js').StarCatalog} o.catalog
   * @param {function(number, number): boolean} o.shownAt whether the sky is drawn at a pixel
   * @param {function(Pick|null): void} o.onPick
   */
  constructor(o) {
    Object.assign(this, o);
    this.reading = false;
    this.at = [0, 0];

    this.plate = document.createElement('div');
    this.plate.className = 'figure-plate';
    this.plate.setAttribute('role', 'status');
    this.plate.hidden = true;
    this.name = document.createElement('b');
    this.plate.append(this.name);

    this.reticle = document.createElement('div');
    this.reticle.className = 'reticle';
    this.reticle.hidden = true;
    this.host.append(this.reticle, this.plate);

    this.figures.onPlace = (at) => this._place(at);
    this._bind();
  }

  _bind() {
    const target = this.map.getTargetElement();
    this.map.on('pointermove', (ev) => {
      if (ev.dragging) return;
      this._endReading();
      this.pickAt(ev.pixel[0], ev.pixel[1]);
    });

    // A touch never hovers, so a tap asks the same question.
    this.map.on('click', (ev) => this.pickAt(ev.pixel[0], ev.pixel[1]));
    this.map.getViewport().addEventListener('pointerleave', () => {
      if (!this.reading) this.clear();
    });

    target.addEventListener('focus', () => {
      if (!target.matches(':focus-visible')) return;
      this.reading = true;
      this.reticle.hidden = false;
      this._readCentre();
    });
    target.addEventListener('blur', () => {
      if (!this.reading) return;
      this._endReading();
      this.clear();
    });
    this.map.on('moveend', () => {
      if (this.reading) this._readCentre();
    });
  }

  _endReading() {
    this.reading = false;
    this.reticle.hidden = true;
  }

  _readCentre() {
    const [w, h] = this.map.getSize() || [0, 0];
    this.pickAt(w / 2, h / 2, RETICLE_REACH);
  }

  /** Light whatever is at a pixel: the figure of the star there, or of the line there. */
  pickAt(px, py, reach) {
    this.at = [px, py];
    const shown = this.shownAt(px, py);
    const hit = shown && this.stars.getVisible() ? this.stars.hitTest(px, py, reach) : null;
    const group = hit
      ? this.figures.figureOf(this.catalog.hip[hit.index])
      : shown
        ? this.figures.figureNear(px, py)
        : null;
    if (!hit && !group) {
      this.clear();
      return;
    }
    if (group) {
      const name = figureName(group, getLocale());

      // Written only on a change: the plate is a live region, and a rewrite is read out.
      if (this.name.textContent !== name) this.name.textContent = name;
    }
    this.figures.setLit(group);
    this.onPick({ star: hit ? hit.index : null, group });
  }

  clear() {
    this.figures.setLit(null);
    this.onPick(null);
  }

  /** Put the name beside the star of the figure the reader is at. */
  _place(at) {
    this.plate.hidden = !at;
    if (!at) return;
    const box = [this.plate.offsetWidth, this.plate.offsetHeight];
    const [x, y] = nameSpot(at, this.at, this.map.getSize(), box);
    this.plate.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
}

/**
 * Where a figure's name goes: beside one of its stars, near the pointer, clear of the figure and
 * inside the field. Never centre it on the figure, which may be wider than the window.
 *
 * @param {{stars: number[][], ring: number, lines: number[][][]}} at the figure on screen
 * @param {number[]} pointer
 * @param {number[]} size the field's width and height
 * @param {number[]} box the name's
 * @returns {number[]} the name's upper left corner
 */
export function nameSpot({ stars, ring, lines }, pointer, [w, h], [bw, bh]) {
  const off = ring + GAP;
  const slant = off * Math.SQRT1_2;
  const held = ([x, y]) => [Math.max(EDGE, Math.min(w - bw - EDGE, x)), Math.max(EDGE, Math.min(h - bh - EDGE, y))];
  let best = held([pointer[0] - bw / 2, pointer[1] - bh - off]);
  let least = Infinity;
  for (const [sx, sy] of stars) {
    if (sx < 0 || sy < 0 || sx > w || sy > h) continue;
    for (const spot of [
      [sx - bw / 2, sy - off - bh],
      [sx - bw / 2, sy + off],
      [sx + off, sy - bh / 2],
      [sx - off - bw, sy - bh / 2],
      [sx + slant, sy - slant - bh],
      [sx - slant - bw, sy - slant - bh],
      [sx + slant, sy + slant],
      [sx - slant - bw, sy + slant],
    ]) {
      const [x, y] = held(spot);
      const inside = (px, py, room) => px > x - room && px < x + bw + room && py > y - room && py < y + bh + room;
      let cost = Math.hypot(x + bw / 2 - pointer[0], y + bh / 2 - pointer[1]);
      for (const [px, py] of stars) if (inside(px, py, ring)) cost += COVERS.star;
      for (const line of lines) if (crossesBox(line, x, y, bw, bh)) cost += COVERS.line;

      // The arrow of a pointer hangs below and to the right of where it points.
      if (inside(pointer[0] + 6, pointer[1] + 9, 10)) cost += COVERS.star;
      if (cost < least) [best, least] = [[x, y], cost];
    }
  }
  return best;
}

/** Whether a stretch of line runs through a box. */
function crossesBox([[x0, y0], [x1, y1]], x, y, w, h) {
  let [from, to] = [0, 1];
  for (const [start, step, low, high] of [
    [x0, x1 - x0, x, x + w],
    [y0, y1 - y0, y, y + h],
  ]) {
    if (Math.abs(step) < 1e-9) {
      if (start < low || start > high) return false;
      continue;
    }
    const [a, b] = [(low - start) / step, (high - start) / step];
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
  }
  return from <= to;
}
