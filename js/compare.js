/** compare.js - hold the plate and the modern sky apart: a glass, a swipe, a key held down. */

import { wireDrop } from './desk.js';
import { t } from './i18n.js';
import { dissolve } from './passage.js';

// Both halves of the map are clipped through a pair of custom properties, so no layer has to
// know it is being compared.
const PLATE = '--clip-plate';
const SKY = '--clip-sky';
const HIDDEN = 'inset(50%)';

// Handle steps, in pixels for the glass and in hundredths for the swipe.
const STEP = 16;
const SWIPE_STEP = 2;
const SHIFT = 4;

const RADIUS = { min: 60, max: 420 };

const ICONS = {
  group: `<path d="M3.5 5h17v14h-17zM12 3v18M12 10l5-5M12 15l8.5-8.5M13.5 19l7-7"/>`,
  lens: `<circle cx="12" cy="12" r="8.5"/><path d="M12 7l1.4 3.6 3.6 1.4-3.6 1.4L12 17l-1.4-3.6L7 12l3.6-1.4z"/>`,
  swipe: `<path d="M12 3.5v17"/><path d="M8.5 8.5 5 12l3.5 3.5M15.5 8.5 19 12l-3.5 3.5"/>`,
  hold: `<path d="M12 3.5l1.9 6.6 6.6 1.9-6.6 1.9L12 20.5l-1.9-6.6L3.5 12l6.6-1.9z"/><path d="M4.5 4.5l15 15"/>`,
};

const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none"
  stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round">${ICONS[name]}</svg>`;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * The clip on each half for one state of the comparison.
 *
 * @param {Object} s
 * @param {'lens'|'swipe'|null} s.tool
 * @param {boolean} s.held the sky is hidden for as long as this is true
 * @param {number} s.split the swipe line, in hundredths of the width
 * @param {{x: number, y: number, r: number}} s.lens in pixels
 * @returns {{plate: string, sky: string}} CSS clip-path values
 */
export function clipsFor({ tool, held, split, lens }) {
  if (held) return { plate: 'none', sky: HIDDEN };
  if (tool === 'swipe') return { plate: `inset(0 ${100 - split}% 0 0)`, sky: `inset(0 0 0 ${split}%)` };
  if (tool === 'lens') return { plate: 'none', sky: `circle(${lens.r}px at ${lens.x}px ${lens.y}px)` };
  return { plate: 'none', sky: 'none' };
}

/** Whether the modern sky is drawn at a pixel, by the same rule clipsFor cuts it to. */
export function skyShownAt({ tool, held, split, lens }, x, y, width) {
  if (held) return false;
  if (tool === 'swipe') return x >= (split / 100) * width;
  if (tool === 'lens') return Math.hypot(x - lens.x, y - lens.y) <= lens.r;
  return true;
}

export class Compare {
  /**
   * @param {Object} o
   * @param {Object} o.map
   * @param {HTMLElement} o.host the map field, which the line and the glass lie on
   * @param {HTMLElement} o.bar where the button the three tools open out of goes
   * @param {function(boolean): void} [o.hideSky] hide the sky while held, for a page whose sky
   *        layer also carries marks of the plate that have to stay
   */
  constructor({ map, host, bar, hideSky }) {
    this.map = map;
    this.host = host;
    this.bar = bar;
    this.hideSky = hideSky;
    this.target = map.getTargetElement();
    this.state = { tool: null, held: false, split: 50, lens: { x: 0, y: 0, r: 0 } };

    this._buildButtons();
    this._buildSwipe();
    this._buildLens();
    this._bindHold();
    new ResizeObserver(() => this._apply()).observe(this.target);
    this._apply();
  }

  shownAt(x, y) {
    return skyShownAt(this.state, x, y, this.target.clientWidth);
  }

  /** Take up a tool, or put it down when it is already in hand. */
  use(tool) {
    dissolve(() => this._use(tool));
  }

  _use(tool) {
    const { state } = this;
    state.tool = state.tool === tool ? null : tool;
    if (state.tool === 'lens' && !state.lens.r) {
      const { clientWidth: w, clientHeight: h } = this.target;
      state.lens = { x: w / 2, y: h / 2, r: clamp(Math.min(w, h) * 0.24, RADIUS.min, RADIUS.max) };
    }
    this._apply();
  }

  hold(on) {
    if (on === this.state.held) return;
    this.state.held = on;
    if (this.hideSky) this.hideSky(on);
    this._apply();
  }

  // ---- Building ----

  _buildButtons() {
    this.el = document.createElement('div');
    this.el.className = 'ol-control cc-mapctl cc-compare';
    this.el.setAttribute('role', 'group');
    label(this.el, 'compare.group');

    // The button carries the drawing of the tool in hand.
    const fold = document.createElement('div');
    fold.className = 'fold';
    this.button = document.createElement('button');
    this.button.type = 'button';
    label(this.button, 'compare.group');
    const menu = document.createElement('div');
    menu.className = 'fold-menu';
    fold.append(this.button, menu);
    this.el.append(fold);
    this.open = wireDrop(this.button, menu);

    this.buttons = {};
    for (const name of ['lens', 'swipe', 'hold']) {
      const button = document.createElement('button');
      button.type = 'button';
      button.innerHTML = icon(name);
      button.setAttribute('aria-pressed', 'false');
      label(button, 'compare.' + name);
      if (name === 'hold') {
        button.dataset.i18nTip = 'compare.hold.tip';
        button.dataset.tip = t('compare.hold.tip');
      } else {
        button.addEventListener('click', () => {
          this.open(false);
          this.use(name);
        });
      }
      this.buttons[name] = button;
      menu.append(button);
    }
    this.bar.append(this.el);
  }

  _buildSwipe() {
    this.line = document.createElement('div');
    this.line.className = 'compare-line';
    this.line.tabIndex = 0;
    this.line.setAttribute('role', 'slider');
    this.line.setAttribute('aria-valuemin', '0');
    this.line.setAttribute('aria-valuemax', '100');
    label(this.line, 'compare.line');
    this.line.dataset.i18nTip = 'tip.line';
    this.line.dataset.tip = t('tip.line');
    const knob = document.createElement('span');
    knob.className = 'compare-knob';
    knob.dataset.tipAt = '';
    this.line.append(knob);
    for (const side of ['plate', 'sky']) {
      const name = document.createElement('span');
      name.className = 'compare-side is-' + side;
      name.dataset.i18n = 'compare.side.' + side;
      name.textContent = t('compare.side.' + side);
      this.line.append(name);
    }
    this.host.append(this.line);

    this._dragging(this.line, (x) => {
      this.state.split = clamp((x / this.target.clientWidth) * 100, 0, 100);
    });
    this.line.addEventListener('keydown', (ev) => {
      const step = SWIPE_STEP * (ev.shiftKey ? SHIFT : 1);
      const to = { ArrowLeft: -step, ArrowRight: step, Home: -100, End: 100 }[ev.key];
      if (to === undefined) return this._putDown(ev);
      ev.preventDefault();
      this.state.split = clamp(this.state.split + to, 0, 100);
      this._apply();
    });
  }

  _buildLens() {
    this.glass = document.createElement('div');
    this.glass.className = 'compare-lens';
    this.grip = document.createElement('button');
    this.grip.type = 'button';
    this.grip.className = 'compare-grip';
    label(this.grip, 'compare.grip');
    this.glass.append(this.grip);
    this.host.append(this.glass);

    // The grip sits on the rim, so the glass is moved by how far the finger has gone.
    this._dragging(this.grip, (x, y, from) => {
      this._moveLens(from.lens.x + x - from.x, from.lens.y + y - from.y);
    });
    this.grip.addEventListener('keydown', (ev) => {
      const { lens } = this.state;
      const step = STEP * (ev.shiftKey ? SHIFT : 1);
      const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[ev.key];
      const grow = { '+': STEP, '=': STEP, '-': -STEP }[ev.key];
      if (!by && !grow) return this._putDown(ev);
      ev.preventDefault();
      if (by) this._moveLens(lens.x + by[0], lens.y + by[1]);
      else lens.r = clamp(lens.r + grow, RADIUS.min, RADIUS.max);
      this._apply();
    });

    // A mouse carries the glass with it. A finger cannot, because the same drag pans.
    this.target.addEventListener('pointermove', (ev) => {
      if (this.state.tool !== 'lens' || ev.pointerType !== 'mouse' || ev.buttons) return;
      const box = this.target.getBoundingClientRect();
      this._moveLens(ev.clientX - box.left, ev.clientY - box.top);
      this._apply();
    });
  }

  _bindHold() {
    const { hold } = this.buttons;
    const release = () => this.hold(false);
    hold.addEventListener('pointerdown', () => this.hold(true));
    for (const type of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) hold.addEventListener(type, release);
    hold.addEventListener('contextmenu', (ev) => ev.preventDefault());

    // Space belongs to whatever has the focus, so it is taken on these two elements only.
    for (const el of [hold, this.target]) {
      el.addEventListener('keydown', (ev) => {
        if (ev.key !== ' ' || ev.target !== el) return;
        ev.preventDefault();
        this.hold(true);
      });
      el.addEventListener('keyup', (ev) => {
        if (ev.key === ' ') release();
      });
    }
    this.target.addEventListener('blur', release);
    window.addEventListener('blur', release);
  }

  // ---- Moving ----

  _dragging(el, move) {
    let from = null;
    const at = (ev) => {
      const box = this.target.getBoundingClientRect();
      return [ev.clientX - box.left, ev.clientY - box.top];
    };
    el.addEventListener('pointerdown', (ev) => {
      const [x, y] = at(ev);
      from = { x, y, lens: { ...this.state.lens } };
      el.setPointerCapture(ev.pointerId);
    });
    el.addEventListener('pointermove', (ev) => {
      if (!from) return;
      move(...at(ev), from);
      this._apply();
    });
    for (const type of ['pointerup', 'pointercancel']) el.addEventListener(type, () => (from = null));
  }

  _moveLens(x, y) {
    const { clientWidth: w, clientHeight: h } = this.target;
    this.state.lens.x = clamp(x, 0, w);
    this.state.lens.y = clamp(y, 0, h);
  }

  _putDown(ev) {
    if (ev.key !== 'Escape') return;
    this.use(this.state.tool);
    this.button.focus();
  }

  _apply() {
    const { tool, held, split, lens } = this.state;
    const { plate, sky } = clipsFor({ ...this.state, held: held && !this.hideSky });
    this.target.style.setProperty(PLATE, plate);
    this.target.style.setProperty(SKY, sky);

    this.button.innerHTML = icon(tool ?? 'group');
    this.button.setAttribute('aria-pressed', String(!!tool));
    this.buttons.lens.setAttribute('aria-pressed', String(tool === 'lens'));
    this.buttons.swipe.setAttribute('aria-pressed', String(tool === 'swipe'));
    this.buttons.hold.setAttribute('aria-pressed', String(held));

    this.line.hidden = tool !== 'swipe';
    this.line.style.left = `${split}%`;
    this.line.setAttribute('aria-valuenow', String(Math.round(split)));

    this.glass.hidden = tool !== 'lens';
    this.glass.style.width = this.glass.style.height = `${2 * lens.r}px`;
    this.glass.style.transform = `translate(${lens.x - lens.r}px, ${lens.y - lens.r}px)`;
  }
}

/** Name an element from the dictionary, now and after a change of language. */
function label(el, key) {
  el.dataset.i18nAria = key;
  el.setAttribute('aria-label', t(key));
}
