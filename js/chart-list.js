/** chart-list.js - the library as folded lists, one per set, which both pages choose from. */

import { pick, t } from './i18n.js';

// The sets, in the order they are offered. `whole` is whatever is neither Bayer nor IAU.
const GROUPS = [
  { key: 'whole', holds: (id) => !id.startsWith('bayer-') && !id.startsWith('iau-') },
  { key: 'bayer', holds: (id) => id.startsWith('bayer-') },
  { key: 'iau', holds: (id) => id.startsWith('iau-') },
];

/**
 * Fill a host with every chart in the library, the set holding the current one open.
 *
 * @param {HTMLElement} host
 * @param {{charts: Object[]}} library
 * @param {Object} current the row in force, which an address may name from outside the library
 */
export function fillChartList(host, library, current) {
  host.replaceChildren();
  const known = library.charts.some((c) => c.id === current.id);
  if (!known) host.append(chartGroup('other', [current], current));
  for (const group of GROUPS) {
    const rows = library.charts.filter((c) => group.holds(c.id));
    if (rows.length) host.append(chartGroup(group.key, rows, current));
  }
}

/** Call back with the id of a chosen row. Delegated, so a refilled list needs no rewiring. */
export function onChartChosen(host, open) {
  host.addEventListener('click', (ev) => {
    const row = ev.target.closest('[data-chart]');
    if (row) open(row.dataset.chart);
  });
}

function chartGroup(key, rows, current) {
  const details = document.createElement('details');
  details.className = 'chart-group';
  details.open = rows.some((c) => c.id === current.id);

  const summary = document.createElement('summary');
  const name = document.createElement('span');
  name.className = 'chart-group-name';
  name.textContent = t('chart.group.' + key);
  const count = document.createElement('span');
  count.className = 'chart-group-count';
  count.textContent = String(rows.length);
  summary.append(name, count);

  const list = document.createElement('ul');
  list.className = 'chart-rows';
  list.append(...rows.map((chart) => chartRow(chart, chart.id === current.id)));
  details.append(summary, list);
  return details;
}

function chartRow(chart, isCurrent) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chart-row';
  button.dataset.chart = chart.id;
  button.textContent = pick(chart.title) || chart.id;
  if (isCurrent) {
    button.classList.add('is-current');

    // Never disabled: some screen readers skip a disabled control.
    button.setAttribute('aria-current', 'true');
  }
  item.append(button);
  return item;
}
