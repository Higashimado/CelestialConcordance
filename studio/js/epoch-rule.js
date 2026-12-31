/** epoch-rule.js - the scale of years with the date a solve settles on, and how sure it is. */

import {
  BAR,
  DEEP,
  dragHand,
  drawEras,
  drawTicks,
  el,
  endRoom,
  FLAG,
  hand,
  nearest,
  NIB,
  onScale,
  placeFlag,
  tipOver,
  within,
  YEAR_MAX,
  YEAR_MIN,
  yearFlag,
} from '../../js/year-rule.js';
import { getLocale, t } from '../../js/i18n.js';
import { yearGlide } from '../../js/passage.js';

// Same years and place as the viewer's scale. A pale band and stroke are the data's answer; the
// coloured hand is the drawn year, draggable so the answer can be checked by eye.

// Pixels the hand must be from the answer for both years to be written side by side.
const BESIDE = 50;

export class EpochRule {
  /**
   * @param {HTMLElement} host
   * @param {Object} o
   * @param {function(): number} o.drawn the year the sky is drawn at, before the hand has one
   * @param {function(number): void} o.onScrub fired while the reader drags the cursor
   */
  constructor(host, o) {
    this.host = host;
    this.onScrub = o.onScrub;
    this.fitted = null;
    this.interval = null;
    this.cursor = null;
    this.svg = el('svg', { preserveAspectRatio: 'none', role: 'slider', tabindex: 0 });
    const step = (year) => {
      const next = onScale(year);
      if (next === this.cursor) return;
      this._show(next);
      this.onScrub(next);
    };
    this.glide = yearGlide(() => this.cursor ?? o.drawn(), step);
    const move = (year) => {
      this.glide.stop();
      step(year);
    };
    const go = (year) => this.glide.to(onScale(year));
    this.flag = yearFlag({ read: () => this.cursor, write: go, scale: this.svg });
    host.append(this.svg, this.flag);
    dragHand(host, {
      flag: this.flag,
      scale: this.svg,
      at: () => this.x(this.cursor),
      take: (px) => move(this.yearAt(px)),
      go: (px) => go(this.yearAt(px)),
    });
    this.svg.addEventListener('keydown', (ev) => {
      const step = ev.shiftKey ? 25 : 1;
      let next = this.cursor ?? this.fitted ?? Math.round((YEAR_MIN + YEAR_MAX) / 2);
      if (ev.key === 'ArrowLeft') next -= step;
      else if (ev.key === 'ArrowRight') next += step;
      else if (ev.key === 'Home' && this.fitted !== null) next = this.fitted;
      else return;
      ev.preventDefault();
      move(next);
    });
    this._ro = new ResizeObserver(() => this.draw());
    this._ro.observe(host);
    this.draw();
  }

  get width() {
    return this.host.clientWidth || 800;
  }

  get height() {
    return this.host.clientHeight || 70;
  }

  /** @param {number} [width] the scale's, passed by repeat callers: reading it forces layout */
  x(year, width = this.width) {
    const room = endRoom();
    const w = width - 2 * room;
    return room + ((year - YEAR_MIN) / (YEAR_MAX - YEAR_MIN)) * w;
  }

  yearAt(px) {
    if (this.fitted !== null && nearest([this.fitted], px, (year) => this.x(year))) return this.fitted;
    const room = endRoom();
    const w = this.width - 2 * room;
    const y = YEAR_MIN + ((px - room) / w) * (YEAR_MAX - YEAR_MIN);
    return onScale(y);
  }

  /** @param {Object|null} report the output of fitChart, or null when there is no fit yet */
  setReport(report) {
    this.fitted = report?.epoch?.estimate ?? null;
    this.interval = report?.epoch?.interval68 || null;
    if (this.cursor === null) this.cursor = this.fitted;
    this.draw();
  }

  setCursor(year) {
    this.glide.stop();
    this._show(year);
  }

  _show(year) {
    this.cursor = year;
    this.draw();
  }

  draw() {
    const w = this.width;
    const h = this.height;
    const svg = this.svg;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const head = FLAG + NIB;
    const top = Math.max(0, Math.round((h - head - DEEP) / 2));
    const axisY = top + head;

    svg.setAttribute('aria-label', t('year.label'));
    svg.setAttribute('aria-valuemin', String(YEAR_MIN));
    svg.setAttribute('aria-valuemax', String(YEAR_MAX));
    svg.setAttribute('aria-valuenow', String(this.cursor ?? YEAR_MIN));

    const geom = { x: (y) => this.x(y, w), from: YEAR_MIN, to: YEAR_MAX };
    drawEras(svg, { ...geom, axisY, lang: getLocale() }, this._likely(axisY));
    drawTicks(svg, { ...geom, axisY, width: w });

    const at = this.cursor === null ? 0 : this.x(this.cursor);
    if (this.fitted !== null) {
      const x = this.x(this.fitted);
      const mark = el('g', { 'data-tip': t('studio.epoch.solved') });
      mark.append(
        el('rect', { x: x - 6, y: axisY - 6, width: 12, height: BAR + 6, class: 'epoch-hit' }),
        el('path', { d: `M${x} ${axisY - 5}V${axisY + BAR}`, class: 'epoch-best' }),
        tipOver(x, top, axisY)
      );
      svg.append(mark);

      // Close to the hand, its own label says the year and would be overlapped.
      if (Math.abs(at - x) > BESIDE)
        svg.append(
          el(
            'text',
            { x: within(x, 32, w), y: axisY - 9, 'text-anchor': 'middle', class: 'epoch-year' },
            String(this.fitted)
          )
        );
    }
    if (this.cursor !== null) svg.append(hand(at, top + FLAG, axisY));
    placeFlag(this.flag, { x: at, top, year: this.cursor, width: w });
  }

  /** The years the answer may lie in, when they are bounded at both ends. */
  _likely(axisY) {
    const { low, high } = this.interval ?? {};
    if (low == null || high == null) return [];
    const [from, to] = [low, high].map((year) => this.x(onScale(year)));
    return [el('rect', { x: from, y: axisY, width: to - from, height: BAR, class: 'epoch-likely' })];
  }
}
