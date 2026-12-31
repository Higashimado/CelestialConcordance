/** point-table.js - the control points as a table, to be worked in or only read. */

import { glossAttr, t } from './i18n.js';

// A label is a dictionary key, or a symbol shared by every language. Keys are told apart by their
// dot, since t() echoes an unknown key.
const COLUMNS = [
  { key: 'index', label: '#', align: 'right' },
  { key: 'label', label: 'studio.table.label', align: 'left' },
  { key: 'polarDistance', label: 'studio.table.polar', gloss: 'polar', align: 'right', digits: 0 },
  { key: 'radialArcmin', label: 'studio.table.radial', gloss: 'radial', align: 'right', digits: 1 },
  { key: 'tangentialArcmin', label: 'studio.table.tangential', gloss: 'tangential', align: 'right', digits: 1 },
  { key: 'arcmin', label: 'studio.table.sky', gloss: 'residual-fit', align: 'right', digits: 1 },
  { key: 'normalised', label: 'σ', gloss: 'sigma', align: 'right', digits: 1 },
];

// A sheet with no pole in its middle has no radius to split a residual along: one column.
const SPLIT = new Set(['radialArcmin', 'tangentialArcmin']);
const columnsFor = (centred) => COLUMNS.filter((c) => (centred ? c.key !== 'arcmin' : !SPLIT.has(c.key)));

/**
 * One row per control point, worst first. The box disables a point reversibly. Without onToggle
 * and onRemove the table is only read, with neither the box nor the cross.
 */
export class PointTable {
  constructor(host, o) {
    this.host = host;
    this.onSelect = o.onSelect;
    this.onHover = o.onHover;
    this.onToggle = o.onToggle;
    this.onRemove = o.onRemove;
    this.fixed = !o.onToggle && !o.onRemove;
    this.sortKey = 'normalised';
    this.sortDescending = true;
    this.rows = [];
    this.selectedId = null;
    this.columns = columnsFor(true);

    // A long star name is cut off where its number stands, so the whole of it is given as a tip.
    host.addEventListener('pointerover', ({ target }) => {
      const cell = target.closest('td.ta-left');
      if (cell) cell.dataset.tip = cell.scrollWidth > cell.clientWidth ? cell.textContent : t('tip.locate');
    });
  }

  /** Whether the chart has a radius for its residuals to be split along. */
  setCentred(centred) {
    this.columns = columnsFor(centred);
  }

  setRows(rows) {
    this.rows = rows;
    this.render();
  }

  setSelected(id) {
    this.selectedId = id;
    for (const tr of this.host.querySelectorAll('tr[data-id]')) {
      tr.classList.toggle('is-selected', tr.dataset.id === id);
    }
  }

  render() {
    if (!this.rows.length) {
      this.host.innerHTML = `<p class="note">${escapeHtml(t('studio.table.empty'))}</p>`;
      return;
    }
    const sorted = [...this.rows].sort((a, b) => {
      const av = a[this.sortKey];
      const bv = b[this.sortKey];
      if (typeof av === 'string') return this.sortDescending ? bv.localeCompare(av) : av.localeCompare(bv);
      const an = Number.isFinite(av) ? av : -Infinity;
      const bn = Number.isFinite(bv) ? bv : -Infinity;
      return this.sortDescending ? bn - an : an - bn;
    });

    const head = this.columns
      .map(
        (c) =>
          `<th data-key="${c.key}" class="ta-${c.align}"${c.gloss ? glossAttr(c.gloss) : tipAttr('tip.sort')}${this._sortOf(c.key)}>${escapeHtml(
            c.label.includes('.') ? t(c.label) : c.label
          )}</th>`
      )
      .join('');
    const body = sorted
      .map((r) => {
        const cells = this.columns
          .map((c) => {
            const v = r[c.key];
            const text =
              c.digits === undefined ? escapeHtml(String(v ?? '')) : Number.isFinite(v) ? v.toFixed(c.digits) : '';
            const flagged = c.key === 'normalised' && r.flags?.includes('large-residual');
            const flag = flagged ? ` is-flagged"${tipAttr('studio.chip.outliers')}` : '"';
            return `<td class="ta-${c.align}${flag}>${text}</td>`;
          })
          .join('');
        const box = `<td class="ta-center"><label class="cell-toggle"${tipAttr('studio.table.enable')}><input type="checkbox" ${r.enabled ? 'checked' : ''} data-toggle="${r.id}" aria-label="${escapeHtml(t('studio.table.enable'))}"></label></td>`;
        const cross = `<td class="ta-center"><button type="button" class="row-x" data-remove="${r.id}"${tipAttr('studio.table.remove')} aria-label="${escapeHtml(t('studio.table.remove'))}">&times;</button></td>`;
        return `<tr data-id="${r.id}" class="${r.enabled ? '' : 'is-off'}${r.id === this.selectedId ? ' is-selected' : ''}">
          ${this.fixed ? cells : box + cells + cross}</tr>`;
      })
      .join('');

    const scrolled = this.host.querySelector('tbody')?.scrollTop ?? 0;
    const heads = this.fixed ? head : `<th></th>${head}<th></th>`;
    this.host.innerHTML = `<table class="points${this.fixed ? ' is-fixed' : ''}"><thead><tr>${heads}</tr></thead><tbody>${body}</tbody></table>`;
    this.host.querySelector('tbody').scrollTop = scrolled;
    this._bind();
  }

  _sortOf(key) {
    return this.sortKey === key ? ` aria-sort="${this.sortDescending ? 'descending' : 'ascending'}"` : '';
  }

  _bind() {
    for (const th of this.host.querySelectorAll('th[data-key]')) {
      th.addEventListener('click', () => {
        const key = th.dataset.key;
        if (this.sortKey === key) this.sortDescending = !this.sortDescending;
        else {
          this.sortKey = key;
          this.sortDescending = key !== 'label';
        }
        this.host.querySelector('tbody').scrollTop = 0;
        this.render();
      });
    }
    for (const tr of this.host.querySelectorAll('tr[data-id]')) {
      tr.addEventListener('click', (ev) => {
        if (ev.target.closest('input, button')) return;
        this.onSelect(tr.dataset.id);
      });
      tr.addEventListener('mouseenter', () => this.onHover(tr.dataset.id));
      tr.addEventListener('mouseleave', () => this.onHover(null));
    }
    for (const box of this.host.querySelectorAll('input[data-toggle]')) {
      box.addEventListener('change', () => this.onToggle(box.dataset.toggle));
    }
    for (const button of this.host.querySelectorAll('button[data-remove]')) {
      button.addEventListener('click', () => this.onRemove(button.dataset.remove));
    }
  }
}

const tipAttr = (key) => ` data-tip="${escapeHtml(t(key))}"`;

export function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}
