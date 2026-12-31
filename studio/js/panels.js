/** panels.js - the candidate picker. */

import { NARROW, NEAT } from '../../js/desk.js';
import { t } from '../../js/i18n.js';
import { escapeHtml } from '../../js/point-table.js';

// Clear space between the picker and anything it must not cover, in pixels.
const ROOM = 8;

// Clearance round the clicked place, whose neighbours the list is read against.
const CLEAR = 28;

// ---- Candidate picker ----

/** Ranked stars a click might have meant, under the title; marked on the chart; digits pick. */
export class CandidatePicker {
  /**
   * @param {HTMLElement} host
   * @param {Object} o
   * @param {function(Object): void} o.onPick
   * @param {function(): void} o.onCancel
   * @param {function(Object|null): void} o.onHover candidate in hand, by pointer or keys
   * @param {function(string): Object[]} o.onSearch every star whose name matches
   * @param {function(): void} o.onMark keep the click as a mark without naming a star
   * @param {function(Object): string} o.label a candidate's name in the current sky culture
   */
  constructor(host, o) {
    this.host = host;
    this.onPick = o.onPick;
    this.onCancel = o.onCancel;
    this.onHover = o.onHover || (() => {});
    this.onSearch = o.onSearch;
    this.onMark = o.onMark || (() => {});
    this.label = o.label;
    this.items = [];
    this.ranked = [];
    this.index = 0;
    this.el = document.createElement('div');
    this.el.className = 'picker panel';
    this.el.dataset.subject = 'points';
    this.el.hidden = true;

    // Built once and refilled: an innerHTML rebuild would drop the caret from the search field.
    this.el.innerHTML = `<header class="panel-head">
        <h2 id="picker-title"></h2>
        <button type="button" class="panel-close" data-i18n-aria="ui.close" data-i18n-tip="ui.close">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor"
            stroke-width="1.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </header>
      <div class="picker-cols"></div>
      <div class="picker-list"></div>
      <div class="picker-foot">
        <button type="button" class="picker-mark" data-i18n-tip="tip.mark">
          <span class="picker-key">0</span>
          <span class="picker-name" data-i18n="studio.picker.mark"></span>
        </button>
        <input type="search" class="picker-search" data-i18n-aria="studio.picker.search"
          data-i18n-placeholder="studio.picker.search.placeholder" />
      </div>`;
    this.heads = this.el.querySelector('.picker-cols');
    this.list = this.el.querySelector('.picker-list');
    this.title = this.el.querySelector('#picker-title');
    this.field = this.el.querySelector('.picker-search');

    // In the foot so it is reachable with an empty list; key 0 never collides with rows 1 to 9.
    this.el.querySelector('.picker-mark').addEventListener('click', () => this.onMark());
    this.el.querySelector('.panel-close').addEventListener('click', () => this.onCancel());
    this.field.addEventListener('input', () => this._runSearch());
    this.field.addEventListener('keydown', (ev) => this._fieldKey(ev));
    host.appendChild(this.el);
  }

  get open() {
    return !this.el.hidden;
  }

  show(items, screenXY) {
    this.ranked = items;
    this.items = items;
    this.index = 0;
    this.field.value = '';
    this._render();
    this.el.hidden = false;
    const lift = this._place(screenXY);

    // The first row opens marked, because it opens as the one Enter would take.
    this.onHover(items[0] || null);
    return lift;
  }

  hide() {
    this.el.hidden = true;
    this.items = [];
    this.ranked = [];
    this.field.value = '';
  }

  /** Move the caret into the search field without disturbing the list under it. */
  focusSearch() {
    this.field.focus();
    this.field.select();
  }

  move(delta) {
    if (!this.items.length) return;
    this.index = (this.index + delta + this.items.length) % this.items.length;
    this._render();
    this.onHover(this.items[this.index]);
  }

  pickAt(n) {
    if (n < 0 || n >= this.items.length) return;
    this.onPick(this.items[n]);
  }

  pickCurrent() {
    if (this.items.length) this.onPick(this.items[this.index]);
  }

  /** Keep the click as a place, and say nothing about which star is there. */
  mark() {
    this.onMark();
  }

  _runSearch() {
    const q = this.field.value.trim();
    this.items = q ? this.onSearch(q) : this.ranked;
    this.index = 0;
    this._render();
    this.onHover(this.items[0] || null);
  }

  _fieldKey(ev) {
    // The search field keeps the number keys (北斗, the Big Dipper, is typed there); the rest work.
    if (ev.key === 'Escape') {
      ev.preventDefault();
      if (this.field.value) {
        this.field.value = '';
        this._runSearch();
        return;
      }
      this.onCancel();
      return;
    }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      this.pickCurrent();
      return;
    }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      this.move(ev.key === 'ArrowDown' ? 1 : -1);
    }
  }

  /**
   * Stand the list under the title, moved down to clear the click; on a phone it is a sheet.
   *
   * @returns {number} how far the map has to go up for the click to show over it, in pixels
   */
  _place([x, y]) {
    const box = this.host.getBoundingClientRect();
    const globe = document.getElementById('globe').getBoundingClientRect();
    this.el.style.left = this.el.style.top = '';
    const [w, h] = [this.el.offsetWidth, this.el.offsetHeight];
    let [left, top] = [this.el.offsetLeft, this.el.offsetTop];
    if (innerWidth <= NARROW) return Math.max(0, y + CLEAR + h - box.height);
    const covered = x > left - CLEAR && x < left + w + CLEAR && y > top - CLEAR && y < top + h + CLEAR;
    if (covered) {
      if (y + CLEAR + h <= globe.top - box.top - ROOM) top = y + CLEAR;
      else left = Math.min(x + CLEAR, box.width - w - NEAT - ROOM);
    }
    this.el.style.left = `${left}px`;
    this.el.style.top = `${top}px`;
    return 0;
  }

  _render() {
    const searching = this.field.value.trim().length > 0;
    this.title.textContent = searching ? t('studio.picker.found', { n: this.items.length }) : t('studio.picker.title');
    this.heads.hidden = !this.items.length;
    if (!this.items.length) {
      this.list.innerHTML = searching
        ? `<div class="picker-empty">${escapeHtml(t('studio.picker.none'))}</div>`
        : `<div class="picker-empty">${escapeHtml(t('studio.picker.empty'))}</div>`;
      return;
    }

    // Both boxes reserve the scrollbar gutter, or names drift off their columns.
    this.heads.innerHTML = `<span></span>
        <span>${escapeHtml(t('studio.picker.star'))}</span>
        <span class="picker-colnum">${escapeHtml(t('legend.mag'))}</span>
        <span class="picker-colnum">${escapeHtml(t('studio.picker.distance'))}</span>`;
    this.list.innerHTML = this.items
      .map((c, i) => {
        const sel = i === this.index ? ' is-current' : '';

        // A searched star may be off the chart, so never show a missing distance as zero.
        const away = Number.isFinite(c.distancePx)
          ? `<span class="picker-num">${c.distancePx.toFixed(0)}</span>`
          : `<span class="picker-num is-absent">${escapeHtml(t('studio.picker.absent'))}</span>`;
        return `<button type="button" class="picker-row${sel}" data-i="${i}">
          <span class="picker-key">${i + 1}</span>
          <span class="picker-name">${escapeHtml(this.label(c))}</span>
          <span class="picker-num">${c.mag.toFixed(1)}</span>
          ${away}
        </button>`;
      })
      .join('');
    for (const button of this.list.querySelectorAll('.picker-row')) {
      const item = this.items[Number(button.dataset.i)];
      button.addEventListener('click', () => this.onPick(item));

      // Leaving the list falls back to the keyboard's current row.
      button.addEventListener('mouseenter', () => this.onHover(item));
      button.addEventListener('mouseleave', () => this.onHover(this.items[this.index] || null));
    }
  }
}
