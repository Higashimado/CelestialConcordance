/** colophon.js - whose plate is on the desk, and what was done to it, on both pages. */

import { holdersOf } from './chart-source.js';
import { gloss, pick, t } from './i18n.js';
import { planeRows } from './map-controls.js';

/**
 * Write the source leaf: the holders first, then what the plate is of, and what was done to it,
 * which the holding libraries' terms ask to be stated.
 *
 * @param {Object} entry the catalogue row
 * @param {boolean} subject whether this is the stone the site is about
 * @param {Object} placement the plane the plate is registered through, from the chart's seed
 * @param {number} [year] the epoch of its stars, when no scale of years on the page says it
 */
export function writeColophon(entry, subject, placement, year) {
  const holders = holdersOf(entry);
  const stone = [
    [t('source.stele'), t('source.stele.at'), gloss('stele')],
    [t('source.drawn'), t('source.drawn.by'), gloss('drawn')],
    [t('source.engraved'), t('source.engraved.by'), gloss('engraved')],
    [t('source.stars'), t('stars.count', { n: 1434 }), gloss('engraved-stars')],
    [t('source.shelfmark'), 'RB00033991', gloss('shelfmark')],
  ];
  const rubbing = entry.filter === 'rubbing';
  const treated = t(rubbing ? 'source.treated.rubbing' : 'source.treated.print');
  const how = gloss(rubbing ? 'treated-rubbing' : 'treated-print');
  writeRows(document.getElementById('prov'), [
    ...(holders.length ? [[t('source.holder'), holders, gloss('holder')]] : []),
    ...(subject ? stone : []),
    ...(year ? [[t('source.epoch'), t('chart.year', { year }), gloss('epoch')]] : []),
    [t('source.treated'), treated, gloss('treated'), how],
    ...planeRows(placement),
  ]);
}

/** Fill a definition list with rows of a name, a value or several, and the meaning of each. */
export function writeRows(dl, rows) {
  dl.replaceChildren(
    ...rows.flatMap(([name, value, meaning, valueMeaning]) => {
      const [dt, dd] = [document.createElement('dt'), document.createElement('dd')];
      dt.textContent = name;
      if (meaning) dt.dataset.gloss = meaning;
      if (Array.isArray(value))
        dd.append(...value.map((one) => Object.assign(document.createElement('span'), { textContent: one })));
      else writeValue(dd, value, valueMeaning);
      return [dt, dd];
    })
  );
}

/** Put a value in its cell, its meaning on the words alone so that the card stands over them. */
export function writeValue(dd, value, meaning) {
  if (!meaning) {
    dd.textContent = value;
    return;
  }
  const span = Object.assign(document.createElement('span'), { textContent: value });
  span.dataset.gloss = meaning;
  dd.replaceChildren(span);
}

/** Write the cartouche, which is the chart's title and nothing else. */
export function writeCartouche(entry) {
  document.getElementById('chart-title-text').textContent = pick(entry.title) || entry.id;
}
