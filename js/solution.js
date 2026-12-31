/** solution.js - solve a chart by its control points and write up the result, on both pages. */

import { writeValue } from './colophon.js';
import { fitChart, fitSheet } from './fit/fit.js';
import { pixelToSky, skyToPixel } from './fit/model.js';
import { modelDistortion, resolveForWarp, scoreModel, skyChannels } from './fit/warp.js';
import { gloss, glossAttr, t } from './i18n.js';
import { canvasIdFor, isRound } from './modes.js';
import { escapeHtml } from './point-table.js';
import { TRANSFORM_SLUGS } from './registration.js';

const $ = (id) => document.getElementById(id);

// ---- Solving ----

/** The fewest points the projection model is fitted to. */
export const SOLVE_AT = 4;

const DEFAULT_MODELS = ['gaitu', 'warp'];

/**
 * What a chart can be asked.
 *
 * @returns {{gaitu: boolean, centred: boolean}} whether it offers the projection model, and whether
 *          its residuals split about a centre
 */
export function capabilitiesOf(entry, plane) {
  const gaitu = (entry.models || DEFAULT_MODELS).includes('gaitu');
  return { gaitu, centred: gaitu || (!!entry.projection && isRound(canvasIdFor(plane.law))) };
}

/**
 * Solve a chart, dating it unless its year is known.
 *
 * @param {Object} o
 * @param {Object[]} o.gcps
 * @param {Object} o.catalog
 * @param {Object} o.params where the solve starts
 * @param {Object} o.geometry from normaliseSeed
 * @param {Object} o.plane from geoPlaneFor
 * @param {boolean} o.gaitu
 * @param {boolean} o.centred
 * @param {number} o.epoch the year on show, for a chart no solve can date
 */
export function solveChart({ gcps, catalog, params, geometry, plane, gaitu, centred, epoch }) {
  const { epochRange, fixedEpoch } = geometry;
  const [epochFrom, epochTo] = epochRange;
  if (gaitu) return fitChart(gcps, catalog, { seed: params, epochFrom, epochTo });
  return fitSheet(gcps, catalog, { seed: { ...params, epoch: fixedEpoch ? epochFrom : epoch }, plane, centred });
}

/** The projection model scored like a warp, so that both stand in one table. */
export function modelRow(gcps, { catalog, epoch, plane, params, report }) {
  const points = resolveForWarp(gcps, catalog, epoch, plane);
  const model = scoreModel(points, {
    skyToImage: (ra, dec) => skyToPixel(ra, dec, { ...params, epoch }),
    imageToSky: (x, y) => pixelToSky(x, y, { ...params, epoch }),
  });
  return {
    type: 'gaitu',
    dof: report?.hypotheses.preferred === 'H1' ? 6 : 4,
    available: model.available,
    residuals: model.residuals,
    rmsPx: model.rmsPx,
    rmsArcmin: model.rmsArcmin,
    // From the law's own derivatives, into the same two columns as the warps'.
    distortion: modelDistortion(points, { ...params, epoch }),
    loo: report?.crossValidation
      ? {
          rmsPx: report.crossValidation.rmsPx,
          rmsArcmin: report.crossValidation.rmsArcmin,
        }
      : null,
  };
}

// ---- The Points ----

/** The rows of the point table, with what a solve says of each when there is one. */
export function pointRows(gcps, report, label) {
  const byHip = new Map((report?.points ?? []).map((p) => [p.hip, p]));
  return gcps.map((g, i) => {
    const r = byHip.get(g.hip);
    return {
      id: g.id,
      index: i + 1,
      enabled: g.enabled,
      label: label(g.hip),
      polarDistance: r && 90 - r.ofDate.dec,
      radialArcmin: r?.radialArcmin,
      tangentialArcmin: r?.tangentialArcmin,
      arcmin: r?.arcmin,
      normalised: r?.normalised,
      flags: r?.flags || [],
    };
  });
}

/** How many points a solve found far out, which are the red figures of the table. */
export const outliersOf = (report) => (report?.points ?? []).filter((p) => p.flags.includes('large-residual')).length;

/**
 * Point counts and outliers. Count machine-proposed points apart from hand-placed ones, so a
 * mostly proposed file never looks like a chosen one.
 */
export function tallyRows(gcps, marks) {
  return [
    ['studio.chip.off', gcps.filter((g) => !g.enabled).length, 'chip-off'],
    ['studio.chip.proposed', gcps.filter((g) => g.source === 'proposed').length, 'chip-proposed'],
    ['studio.chip.marks', marks, 'chip-marks'],
  ]
    .filter(([, n]) => n)
    .map(([key, n, slug]) => [t(key), String(n), gloss(slug)]);
}

// ---- The Transformations ----

const TRANSFORM_LABELS = { gaitu: 'gaitu', ...TRANSFORM_SLUGS };

/**
 * The table of transformations, one row to each, with the one that draws marked.
 *
 * @param {HTMLElement} host
 * @param {Object|null} c what compareWarps answered, with the model's row when the chart has one
 * @param {string} selected
 * @param {function(string): void} [onUse] draw through a pressed row. Without it the
 *        table is read only.
 */
export function writeComparison(host, c, selected, onUse) {
  if (!c) {
    host.innerHTML = `<p class="note">${escapeHtml(t('studio.transforms.empty'))}</p>`;
    return;
  }
  const rows = c.model ? [c.model, ...c.rows] : c.rows;
  const cells = rows
    .map((r) => {
      const slug = TRANSFORM_LABELS[r.type];
      const name = slug ? t('transform.' + slug) : r.type;
      const meaning = slug ? gloss('transform-' + slug) : '';
      const on = r.type === selected;
      const dof = r.dof === null || r.dof === undefined ? 'n' : String(r.dof);

      // Put the definition on every name, fitted or not.
      const tag = meaning ? `<span class="tf-name" data-gloss="${escapeHtml(meaning)}">${name}</span>` : name;
      if (!r.available) {
        // A pending row can be pressed, which fits it. One that cannot be fitted gets no data-type
        // and takes no click.
        const pick = r.pending ? ` data-type="${r.type}"` : '';
        return `<tr${pick} class="is-off${r.pending ? ' is-pending' : ''}"><td class="ta-left">${tag}</td><td class="ta-right">${dof}</td>
          <td class="ta-right" colspan="3">${escapeHtml(reasonOf(r))}</td></tr>`;
      }

      // Out of sample only: an in-sample number would read zero for the spline on every chart.
      const looPx = r.loo ? r.loo.rmsPx.toFixed(1) : '';
      const looSky = Number.isFinite(r.loo?.rmsArcmin) ? r.loo.rmsArcmin.toFixed(1) : '';
      return `<tr data-type="${r.type}" class="${on ? 'is-selected' : ''}">
        <td class="ta-left">${tag}</td>
        <td class="ta-right">${dof}</td>
        <td class="ta-right">${r.rmsPx.toFixed(1)}</td>
        <td class="ta-right">${looPx}</td>
        <td class="ta-right">${looSky}</td>
      </tr>`;
    })
    .join('');

  // Each column head carries its definition and unit.
  host.innerHTML = `<table class="points transforms${onUse ? '' : ' is-fixed'}">
      <thead><tr><th></th>
      <th class="ta-right"${glossAttr('dof')}>${escapeHtml(t('studio.dof'))}</th>
      <th class="ta-right"${glossAttr('fit_px')}>${escapeHtml(t('studio.insample'))}</th>
      <th class="ta-right"${glossAttr('loo_px')}>${escapeHtml(t('studio.loo'))}</th>
      <th class="ta-right"${glossAttr('loo_sky')}>${escapeHtml(t('studio.loo_sky'))}</th></tr></thead>
      <tbody>${cells}</tbody></table>`;
  if (!onUse) return;
  for (const tr of host.querySelectorAll('tr[data-type]')) {
    tr.addEventListener('click', () => onUse(tr.dataset.type));
  }
}

function reasonOf(row) {
  if (row.pending) return '';
  if (!row.reason) return t('studio.transforms.unavailable');
  const m = row.reason.match(/at least (\d+)/);
  return m ? t('studio.transforms.minimum', { n: m[1] }) : row.reason;
}

/**
 * What the drawing transformation did to the paper, shown beside the residual: a spline can reach
 * any residual, and the cost shows here.
 */
export function writeDistortion(row) {
  const d = row?.distortion;
  $('distortion-angle').textContent = d ? `${d.angularDeg.toFixed(1)}°` : '';

  // A sheet folded over itself has no areal scale to give a range of.
  const area = d?.folded ? t('studio.distortion.folded') : `×${Math.pow(2, d?.areaSpread).toFixed(2)}`;
  $('distortion-area').textContent = d ? area : '';
}

/**
 * The drawing row's residual in the sky's two directions. Rewrite it on every change of row.
 *
 * @param {Object} row
 * @param {Object} o
 * @param {Object[]|null} o.points the points fitted to, where the chart has a centre to split about
 * @param {Object} o.params
 * @param {Object} o.plane
 */
export function writeSkyResidual(row, { points, params, plane }) {
  // Prefer the held-out reading: in sample a spline is zero by construction. The name's tip says
  // which one shows.
  const held = row.loo?.held;
  const residuals = held || row.residuals;
  const split = points ? skyChannels(residuals, points, params, plane) : null;
  const show = (id, arcmin, shown, slugs) => {
    const name = $(`${id}-name`);
    name.dataset.i18nGloss = slugs[held ? 1 : 0];
    name.dataset.gloss = gloss(name.dataset.i18nGloss);
    name.hidden = $(id).hidden = !shown;
    $(id).textContent = Number.isFinite(arcmin) ? `${arcmin.toFixed(0)}′` : '';
  };

  // Without a projection centre there is no radial or tangential, so show the sky separation.
  show('rms-sky', held ? row.loo.rmsArcmin : row.rmsArcmin, !split, ['residual-fit', 'residual-loo']);
  show('rms-radial', split?.radialArcmin, !!split, ['radial-fit', 'radial-loo']);
  show('rms-tangential', split?.tangentialArcmin, !!split, ['tangential-fit', 'tangential-loo']);
}

// ---- What The Solve Found ----

// Page-language text for the report's warning codes; an unknown code falls back to English.
const GEOMETRY_WARNING = {
  span: 'studio.warn.span',
  outer: 'studio.warn.outer',
  inner: 'studio.warn.inner',
  octants: 'studio.warn.octants',
};

/** What a solve found, in the rows the leaf holds for it. A chart of a known year is not dated. */
export function writeFindings(report, { dated }) {
  const { chirality, hypotheses, geometry, epoch } = report;
  const { low, high } = epoch.interval68 ?? {};
  const closed = low != null && high != null;
  const span = closed ? `${Math.round(low)} – ${Math.round(high)}` : t('studio.epoch.open');
  $('epoch-solved').textContent = dated ? t('chart.year', { year: epoch.estimate }) : '';
  $('epoch-interval').textContent = dated && epoch.interval68 ? span : '';

  const seen = chirality.value > 0 ? 'ccw' : 'cw';
  const hand = chirality.confident ? seen : 'undecided';
  writeValue($('chirality'), t('studio.chirality.' + hand), chirality.confident && gloss('chirality-' + hand));

  // Radial law and dating spread are findings of the projection model only.
  const law = hypotheses && (hypotheses.preferred === 'H0' ? 'linear' : 'curved');
  if (law) writeValue($('law'), t('studio.law.' + law), gloss('law-' + law));
  else $('law').textContent = '';

  const [warning] = geometry?.warnings ?? [];
  const key = GEOMETRY_WARNING[warning?.code];
  $('geometry-note').textContent = key ? t(key) : (warning?.text ?? '');
}
