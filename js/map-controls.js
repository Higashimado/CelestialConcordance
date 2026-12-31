/** map-controls.js - the controls on the map itself, and the wording for a canvas. */

import { gloss, t } from './i18n.js';
import { canvasIdFor } from './modes.js';

// One square, wordless canvas button opens a menu, the chart's own canvas first. Keep names off
// the button: they would widen the column and move it with the language.

// Icons are inline drawings: no icon font ships, and Unicode glyphs vary by system face.
const ICONS = {
  chart: `<rect x="6" y="3" width="12" height="18"/><circle cx="12" cy="10" r="4.5"/>`,
  sky: `<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M3.5 12h17"/>
        <path d="M5 7.5h14M5 16.5h14"/>`,
  upright: `<path d="M5.4 8.2A8 8 0 1 1 4 12.8M5 3.6v4.8h4.8"/><path d="M12 8.4v7.2M9.6 10.8 12 8.4l2.4 2.4"/>`,
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none"
    stroke="currentColor" stroke-width="1.4" stroke-linejoin="round">${ICONS[name]}</svg>`;
}

/**
 * @typedef {Object} CanvasChoice
 * @property {string} id
 * @property {string} label the canvas's name, which is the law's name
 * @property {string} [detail] the word on the one canvas the chart itself was drawn on
 * @property {string} [tip]
 */

/**
 * A block of map controls. It wears OpenLayers' .ol-control class, which the candidate picker
 * measures to decide where a popover may land.
 */
export class MapControls {
  /**
   * @param {HTMLElement} host
   * @param {Object} o
   * @param {CanvasChoice} o.chart the chart's own canvas
   * @param {CanvasChoice[]} o.sky the canvases that lay the chart on the sky
   * @param {string} o.mode the canvas in force
   * @param {function(string): void} o.onMode
   * @param {string} o.uprightLabel
   * @param {function(): void} o.onUpright turn the canvas back to where it opened
   * @param {function(): Set<string>} o.showing the sky canvases that can show the chart, asked
   *        again each time the menu opens because it follows the registration
   */
  constructor(host, o) {
    this.onMode = o.onMode;
    this.showing = o.showing;
    this.chart = o.chart.id;
    this.choices = [o.chart, ...o.sky];

    this.el = document.createElement('div');
    this.el.className = 'ol-control cc-mapctl';

    // The menu sits beside the button, since a button may not contain interactive content.
    this.canvas = document.createElement('div');
    this.canvas.className = 'cc-canvas fold';
    this.button = pill('chart', t('readout.plane'));
    this.button.setAttribute('aria-haspopup', 'menu');
    this.button.setAttribute('aria-expanded', 'false');
    this.button.addEventListener('click', () => (this.menu.hidden ? this.open() : this.close()));
    this.button.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && !this.menu.hidden) {
        ev.stopPropagation();
        this.close();
      }
      if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
      ev.preventDefault();
      this.open();
      this.focusItem(ev.key === 'ArrowDown' ? 0 : -1);
    });

    this.menu = document.createElement('div');
    this.menu.className = 'cc-canvas-menu';
    this.menu.setAttribute('role', 'menu');
    this.menu.hidden = true;
    this.items = this.choices.map((choice) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'cc-canvas-item';
      item.setAttribute('role', 'menuitemradio');
      item.dataset.mode = choice.id;
      item.innerHTML = `<span class="cc-canvas-name"></span><span class="cc-canvas-detail"></span>`;
      item.querySelector('.cc-canvas-name').textContent = choice.label;
      item.querySelector('.cc-canvas-detail').textContent = choice.detail || '';
      item.addEventListener('click', () => {
        if (!this.shown.has(choice.id)) return;
        this.close();
        this.onMode(choice.id);
      });
      item.addEventListener('keydown', (ev) => this.onItemKey(ev, choice.id));
      this.menu.append(item);
      return item;
    });

    this.canvas.append(this.button, this.menu);
    this.el.append(this.canvas);

    // Listen on the document: a click on any other control must close the menu too.
    this.onDocumentDown = (ev) => {
      if (!this.canvas.contains(ev.target)) this.close();
    };
    document.addEventListener('pointerdown', this.onDocumentDown);

    // Shown only while there is a turn to undo.
    this.upright = pill('upright', o.uprightLabel);
    this.upright.classList.add('cc-upright');
    this.uprightLabel = o.uprightLabel;
    this.setRotation(0);
    this.upright.addEventListener('click', () => o.onUpright());
    this.el.append(this.upright);

    this.setMode(o.mode);
    host.append(this.el);
  }

  /** Take this block off the page, listener and all. */
  remove() {
    document.removeEventListener('pointerdown', this.onDocumentDown);
    this.el.remove();
  }

  onItemKey(ev, id) {
    const at = this.reachable().findIndex((item) => item.dataset.mode === id);
    if (ev.key === 'Escape') {
      ev.preventDefault();
      this.close();
      this.button.focus();
    } else if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      this.focusItem((at + 1) % this.reachable().length);
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      this.focusItem(at - 1);
    }
  }

  /** The canvases a reader can go to. */
  reachable() {
    return this.items.filter((item) => this.shown.has(item.dataset.mode));
  }

  /** @param {number} at a place among those, counted from the end when negative */
  focusItem(at) {
    this.reachable().at(at)?.focus();
  }

  /** Shut the canvases that would come up without the chart. */
  refresh() {
    this.shown = new Set([this.chart, ...this.showing()]);
    for (const [i, item] of this.items.entries()) {
      const isShown = this.shown.has(item.dataset.mode);
      item.setAttribute('aria-disabled', String(!isShown));
      item.dataset.tip = isShown ? (this.choices[i].tip ?? '') : t('mode.beyond');
    }
  }

  open() {
    this.refresh();
    this.menu.hidden = false;
    this.button.setAttribute('aria-expanded', 'true');
  }

  close() {
    this.menu.hidden = true;
    this.button.setAttribute('aria-expanded', 'false');
  }

  /** Say which canvas is in force, on the button's own drawing as well as in the menu. */
  setMode(id) {
    const isChart = id === this.chart;
    this.button.innerHTML = icon(isChart ? 'chart' : 'sky');
    this.button.setAttribute('aria-pressed', String(!isChart));
    for (const item of this.items) item.setAttribute('aria-checked', String(item.dataset.mode === id));
  }

  /** Show how far the canvas is turned; hide the button while there is nothing to undo. */
  setRotation(radians) {
    // Fold into 0..360 so a reader never sees a negative angle.
    const degrees = Math.round((((radians * 180) / Math.PI) % 360) + 360) % 360;
    const text = `${this.uprightLabel} ${degrees}°`;
    this.upright.hidden = degrees === 0;
    document.body.classList.toggle('is-turned', degrees !== 0);
    this.upright.dataset.tip = text;
  }
}

/**
 * The sky canvases as the menu offers them. Only a projection read off the chart is marked; the
 * others' parameters merely frame the sheet.
 */
export function canvasChoices(modes) {
  return Object.values(modes)
    .filter((mode) => mode.id !== 'chart')
    .map((mode) => ({
      id: mode.id,
      label: t('mode.' + mode.id),
      tip: t('mode.' + mode.id + '.tip'),
      detail: mode.measured ? t('mode.own') : '',
    }));
}

/**
 * The projection the chart's pixels are registered through, as name and value rows. It holds
 * across canvases, and an unmeasured chart says here that the polar plane is assumed.
 *
 * @param {{law: string, params: Object, measured: boolean}} placement from the chart's seed
 */
export function planeRows(placement) {
  if (!placement) return [];
  const parallels = parallelsOf(placement);
  const law = 'mode.' + canvasIdFor(placement.law);
  const basis = placement.measured ? 'mode.measured' : 'mode.assumed';
  return [
    [t('readout.plane'), t(law), gloss('plane'), t(law + '.tip')],
    ...(parallels ? [[t('readout.parallel'), parallels, gloss('parallel')]] : []),
    [t('readout.basis'), t(basis), gloss('planes-params'), t(basis + '.tip')],
  ];
}

/** The standard parallels, to a tenth of a degree. */
function parallelsOf({ params = {} }) {
  return ['lat1', 'lat2']
    .filter((name) => Number.isFinite(params?.[name]))
    .map((name) => `${Math.round(params[name] * 10) / 10}°`.replace('-', '−'))
    .join(' ');
}

/** A canvas button: a mark, with the name it goes to carried by the label and the tip. */
function pill(mark, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'cc-mode';
  button.innerHTML = icon(mark);
  button.setAttribute('aria-label', label);
  button.dataset.tip = label;
  return button;
}

/**
 * Carry the rotation across a change of canvas. Each mode builds a fresh view, so re-subscribe
 * here: a caller doing it by hand can attach a shorter handler than at boot.
 *
 * @param {function(number): void} [onRotate] given the new view's rotation in radians
 */
export function keepRotation(map, makeView, onRotate) {
  const rotation = map.getView().getRotation();
  const view = makeView();
  view.setRotation(rotation);
  if (onRotate) view.on('change:rotation', () => onRotate(view.getRotation()));
  map.setView(view);
  return view;
}
