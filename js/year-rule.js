/** year-rule.js - the scale of years, the hand that is moved along it, and the year written out. */

import { NARROW } from './desk.js';
import { getLocale, isHan, pick, t, subscribe as onLocale } from './i18n.js';
import { yearGlide } from './passage.js';

// Keep every chart's year inside these. MAX is the epoch the star catalogue is stated for.
export const YEAR_MIN = 0;
export const YEAR_MAX = 2000;

/** The nearest year the scale has a place for. */
export const onScale = (year) => Math.max(YEAR_MIN, Math.min(YEAR_MAX, Math.round(year)));

// Dynastic bands. Start years are the conventional ones; the last runs to the end of the domain.
export const ERAS = [
  { from: -202, name: { 'zh-Hans': '汉', 'zh-Hant': '漢', en: 'Han', ja: '漢' } },
  {
    from: 220,
    name: {
      'zh-Hans': '三国',
      'zh-Hant': '三國',
      en: 'Three Kingdoms',
      fr: 'Trois Royaumes',
      es: 'Tres Reinos',
      it: 'Tre Regni',
      ja: '三国',
    },
  },
  { from: 265, name: { 'zh-Hans': '晋', 'zh-Hant': '晉', en: 'Jin', ja: '晋' } },
  {
    from: 420,
    name: {
      'zh-Hans': '南北朝',
      'zh-Hant': '南北朝',
      en: 'North and South',
      fr: 'Nord et Sud',
      es: 'Norte y Sur',
      it: 'Nord e Sud',
      ja: '南北朝',
    },
  },
  { from: 581, name: { 'zh-Hans': '隋', 'zh-Hant': '隋', en: 'Sui', ja: '隋' } },
  { from: 618, name: { 'zh-Hans': '唐', 'zh-Hant': '唐', en: 'Tang', ja: '唐' } },
  {
    from: 907,
    name: {
      'zh-Hans': '五代',
      'zh-Hant': '五代',
      en: 'Five Dynasties',
      fr: 'Cinq Dynasties',
      es: 'Cinco Dinastías',
      it: 'Cinque Dinastie',
      ja: '五代',
    },
  },
  { from: 960, name: { 'zh-Hans': '宋', 'zh-Hant': '宋', en: 'Song', ja: '宋' } },
  { from: 1279, name: { 'zh-Hans': '元', 'zh-Hant': '元', en: 'Yuan', ja: '元' } },
  { from: 1368, name: { 'zh-Hans': '明', 'zh-Hant': '明', en: 'Ming', ja: '明' } },
  { from: 1644, name: { 'zh-Hans': '清', 'zh-Hant': '清', en: 'Qing', ja: '清' } },
  {
    from: 1912,
    name: {
      'zh-Hans': '近现代',
      'zh-Hant': '近現代',
      en: 'Modern',
      fr: 'Moderne',
      es: 'Moderna',
      it: 'Moderna',
      ja: '近現代',
    },
  },
];

/** The four dates the Suzhou stone turns on. */
export const ANCHORS = [
  { year: 1052, key: 'anchor.huangyou' },
  { year: 1080, key: 'anchor.yuanfeng' },
  { year: 1190, key: 'anchor.drawn' },
  { year: 1247, key: 'anchor.engraved' },
];

/** Room at either end for half the label of the hand; none on a phone, edge to edge. */
export const endRoom = () => (innerWidth <= NARROW ? 0 : 25);

// How deep the axis and the figures under it are, in pixels.
export const BAR = 21;
const FIGURES = 17;

/** The label on the hand, in pixels. MUST equal the height of .year-flag in the stylesheet. */
export const FLAG = 24;
const FLAG_WIDE = 46;

// From the label down to the axis, where the hand comes to a point.
export const NIB = 5;

// How far the pointer has to travel, in pixels, before a press is a drag.
const SLOP = 3;

/** The axis and the years under it, in pixels. */
export const DEEP = BAR + FIGURES;

// How near a marked year the pointer has to come to be taken as meaning it, in pixels.
const SNAP = 5;

const SVG_NS = 'http://www.w3.org/2000/svg';

export function el(name, attrs, text) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, String(v));
  if (text != null) node.textContent = text;
  return node;
}

export class YearRule {
  /**
   * @param {HTMLElement} host
   * @param {Object} o
   * @param {number} o.year
   * @param {{year: number, key: string}[]} o.anchors the dates to mark, in order
   * @param {function(number): void} o.onChange fired continuously while dragging
   */
  constructor(host, o) {
    this.host = host;
    this.year = o.year;
    this.anchors = o.anchors;
    this.onChange = o.onChange;
    this.lang = getLocale();
    this.svg = el('svg', { preserveAspectRatio: 'none', role: 'slider', tabindex: 0 });
    const step = (year) => {
      if (onScale(year) === this.year) return;
      this._show(year);
      this.onChange(this.year);
    };
    this.glide = yearGlide(() => this.year, step);
    const move = (year) => {
      this.glide.stop();
      step(year);
    };
    const go = (year) => this.glide.to(onScale(year));
    this.flag = yearFlag({ read: () => this.year, write: go, scale: this.svg });
    host.append(this.svg, this.flag);

    dragHand(host, {
      flag: this.flag,
      scale: this.svg,
      at: () => this.x(this.year),
      take: (px) => move(this.yearAt(px)),
      go: (px) => go(this.yearAt(px)),
    });
    this.svg.addEventListener('keydown', (ev) => {
      const step = ev.shiftKey ? 25 : ev.ctrlKey ? 100 : 1;
      const next = {
        ArrowLeft: this.year - step,
        ArrowRight: this.year + step,
        Home: YEAR_MIN,
        End: YEAR_MAX,
      }[ev.key];
      if (next === undefined) return;
      ev.preventDefault();
      move(next);
    });
    onLocale((lang) => {
      this.lang = lang;
      this.draw();
    });
    this._ro = new ResizeObserver(() => this.draw());
    this._ro.observe(host);
    this.draw();
  }

  get width() {
    return this.host.clientWidth || 800;
  }

  get height() {
    return this.host.clientHeight || 84;
  }

  /** @param {number} [width] the scale width, passed to avoid a layout on every call */
  x(year, width = this.width) {
    const room = endRoom();
    const w = width - 2 * room;
    return room + ((year - YEAR_MIN) / (YEAR_MAX - YEAR_MIN)) * w;
  }

  yearAt(px) {
    const marked = nearest(this.anchors, px, (a) => this.x(a.year));
    if (marked) return marked.year;
    const room = endRoom();
    const w = this.width - 2 * room;
    const y = YEAR_MIN + ((px - room) / w) * (YEAR_MAX - YEAR_MIN);
    return onScale(y);
  }

  setYear(year) {
    this.glide.stop();
    this._show(year);
  }

  _show(year) {
    const clamped = onScale(year);
    if (clamped === this.year) return;
    this.year = clamped;
    this.draw();
  }

  // ---- Drawing ----

  draw() {
    const w = this.width;
    const h = this.height;
    const svg = this.svg;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const head = FLAG + NIB;
    const top = Math.max(0, Math.round((h - head - DEEP) / 2));
    const axisY = top + head;
    const x = (y) => this.x(y, w);
    drawEras(svg, { x, axisY, lang: this.lang, from: YEAR_MIN, to: YEAR_MAX });
    drawTicks(svg, { x, axisY, from: YEAR_MIN, to: YEAR_MAX, width: w });

    for (const { year, key } of this.anchors) {
      const at = x(year);
      const mark = el('g', {
        class: 'anchor',
        // The label of the hand gives the year while it stands here.
        'data-tip': year === this.year ? t(key) : `${year} ${t(key)}`,
      });
      mark.append(
        el('rect', { x: at - 6, y: axisY - 6, width: 12, height: BAR + 6, class: 'anchor-hit' }),
        el('path', { d: `M${at} ${axisY - 5}V${axisY + BAR}` })
      );
      if (Math.abs(x(this.year) - at) < FLAG_WIDE) mark.append(tipOver(at, top, axisY));
      svg.append(mark);
    }

    svg.append(hand(x(this.year), top + FLAG, axisY));
    placeFlag(this.flag, { x: x(this.year), top, year: this.year, width: w });
    svg.setAttribute('aria-label', t('year.label'));
    for (const [name, value] of [
      ['min', YEAR_MIN],
      ['max', YEAR_MAX],
      ['now', this.year],
    ]) {
      svg.setAttribute('aria-value' + name, String(value));
    }
  }
}

// ---- Scale Primitives ----

// Shared with the workbench's scale of years.

/**
 * The mark a pointer is close enough to mean, or null.
 *
 * @template T
 * @param {T[]} marks
 * @param {number} px where the pointer is along the scale
 * @param {function(T): number} at where a mark is
 * @returns {T|null}
 */
export function nearest(marks, px, at) {
  let best = null;
  let reach = SNAP;
  for (const mark of marks) {
    const away = Math.abs(at(mark) - px);
    if (away <= reach) {
      best = mark;
      reach = away;
    }
  }
  return best;
}

/**
 * The axis: a band of the dynasties, one in two shaded, each named where its name fits and given
 * a tip where it does not.
 *
 * @param {SVGElement} svg
 * @param {{x: function(number): number, axisY: number, lang: string,
 *          from: number, to: number}} geom
 * @param {SVGElement[]} [wash] what is laid on the band under the names
 */
export function drawEras(svg, geom, wash = []) {
  const { axisY } = geom;
  const names = [];
  for (let i = 0; i < ERAS.length; i++) {
    const start = ERAS[i].from;
    const end = i + 1 < ERAS.length ? ERAS[i + 1].from : geom.to;
    const x0 = geom.x(Math.max(start, geom.from));
    const width = geom.x(Math.min(end, geom.to)) - x0;
    if (width < 1) continue;
    const name = pick(ERAS[i].name, geom.lang);
    const fits = width >= (isHan(geom.lang) ? 1 + name.length * 13 : 8 + name.length * 7);
    const span = el('rect', { x: x0, y: axisY, width, height: BAR, class: i % 2 ? 'era is-shaded' : 'era' });
    if (!fits) span.dataset.tip = `${name} ${start} – ${end}`;
    svg.append(span);
    if (fits) {
      const at = { x: x0 + width / 2, y: axisY + BAR / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central' };
      names.push(el('text', { ...at, class: 'era-name' }, name));
    }
  }
  svg.append(...wash, ...names);
}

/** Holds a mark's card above the year that is written over the mark, which it would cover. */
export const tipOver = (x, top, axisY) =>
  el('rect', { x: x - 0.5, y: top, width: 1, height: axisY - top, fill: 'none', 'data-tip-at': '' });

/**
 * The hand: a line across the axis, from a point under the label it carries.
 *
 * @param {number} x
 * @param {number} from the foot of the label
 * @param {number} axisY
 */
export function hand(x, from, axisY) {
  return el('path', {
    class: 'hand',
    d: `M${x} ${axisY + BAR}V${from + NIB}L${x - NIB} ${from}H${x + NIB}L${x} ${from + NIB}`,
  });
}

/**
 * The label the hand carries: the year, and a field to type an exact one in.
 *
 * @param {Object} o
 * @param {function(): (number|null)} o.read the year in force
 * @param {function(number): void} o.write given a year that was typed, which may be off the scale
 * @param {SVGElement} o.scale what takes the keyboard back when the typing is done
 * @returns {HTMLInputElement}
 */
export function yearFlag({ read, write, scale }) {
  const input = document.createElement('input');
  Object.assign(input, { type: 'text', inputMode: 'numeric', maxLength: 4, tabIndex: -1, className: 'year-flag' });
  const commit = () => {
    const year = Number.parseInt(input.value, 10);
    if (Number.isFinite(year)) write(year);
    input.value = String(read() ?? '');
  };
  input.addEventListener('focus', () => input.select());
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (ev) => {
    const by = { ArrowUp: 1, ArrowDown: -1 }[ev.key];
    if (by) {
      ev.preventDefault();
      write(read() + by);
    } else if (ev.key === 'Enter' || ev.key === 'Escape') {
      if (ev.key === 'Escape') input.value = String(read() ?? '');
      ev.stopPropagation();
      scale.focus();
    }
  });
  return input;
}

/** The middle of something so wide, as near its place as the ends of the scale let it stand. */
export const within = (x, wide, width) => Math.max(wide / 2, Math.min(width - wide / 2, x));

/** Stand the label over its year, or put it away while there is none. */
export function placeFlag(flag, { x, top, year, width }) {
  flag.hidden = year === null;
  if (year === null) return;
  flag.style.left = `${within(x, FLAG_WIDE, width)}px`;
  flag.style.top = `${top}px`;
  flag.value = String(year);
  flag.setAttribute('aria-label', t('year.label'));
  flag.dataset.tip = t('tip.year');
}

/**
 * Drag the hand: a press on the scale sends it to the pointer, and its label keeps its distance.
 * A press on the label that goes nowhere opens it to typing.
 *
 * @param {HTMLElement} host
 * @param {Object} o
 * @param {HTMLInputElement} o.flag
 * @param {SVGElement} o.scale what the keyboard moves
 * @param {function(): number} o.at where the hand stands, in pixels along the host
 * @param {function(number): void} o.take given where a drag has it
 * @param {function(number): void} o.go given where a press on the scale sends it
 */
export function dragHand(host, { flag, scale, at, take, go }) {
  let held = null;
  const along = (ev) => ev.clientX - host.getBoundingClientRect().left;
  const typing = (ev) => ev.target === flag && document.activeElement === flag;

  host.addEventListener('pointerdown', (ev) => {
    if (typing(ev)) return;
    const from = along(ev);
    const byFlag = ev.target === flag;
    scale.focus({ preventScroll: true });
    host.setPointerCapture(ev.pointerId);
    held = { from, off: byFlag ? from - at() : 0, byFlag, moved: false };
    if (!byFlag) go(from);
  });

  // The press would otherwise put the caret in the label before it is known to be no drag.
  host.addEventListener('mousedown', (ev) => {
    if (!typing(ev)) ev.preventDefault();
  });
  host.addEventListener('pointermove', (ev) => {
    if (!held) return;
    const px = along(ev);
    held.moved ||= Math.abs(px - held.from) > SLOP;
    if (held.moved) take(px - held.off);
  });
  host.addEventListener('pointerup', () => {
    if (held?.byFlag && !held.moved) flag.focus();
    held = null;
  });
  host.addEventListener('pointercancel', () => {
    held = null;
  });
}

/** The outline of the axis, and under it a division at every year that is written. */
export function drawTicks(svg, geom) {
  const { axisY } = geom;
  const [from, to] = [geom.x(geom.from), geom.x(geom.to)];
  const foot = axisY + BAR;
  svg.append(el('path', { d: `M${from} ${axisY}H${to}V${foot}H${from}Z`, class: 'axis' }));
  const century = geom.x(geom.from + 100) - geom.x(geom.from);
  const labelled = [100, 200, 400].find((years) => (century * years) / 100 > 42) ?? 800;
  for (let y = Math.ceil(geom.from / labelled) * labelled; y <= geom.to; y += labelled) {
    const x = geom.x(y);
    svg.append(
      el('path', { d: `M${x} ${foot}v4`, class: 'tick' }),
      el(
        'text',
        { x: within(x, 4 + 7 * String(y).length, geom.width), y: foot + FIGURES - 1, 'text-anchor': 'middle' },
        String(y)
      )
    );
  }
}
