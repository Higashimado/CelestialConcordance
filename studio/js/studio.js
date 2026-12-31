/** studio.js - the control point workbench: boot, wiring and keys. */

import { Map as OLMap, defaultControls } from '../../vendor/js/cc-vendor.js';
import { token } from '../../js/tokens.js';
import { loadChart } from '../../js/chart-source.js';
import { TRANSFORM_SLUGS } from '../../js/registration.js';
import { loadLibrary, defaultEntry, chartEntry } from '../../js/chart-library.js';
import { fillChartList, onChartChosen } from '../../js/chart-list.js';
import { wireCleanDesk } from '../../js/clean-desk.js';
import { writeCartouche, writeColophon, writeRows } from '../../js/colophon.js';
import { showCanvas, showPhoto, wireDrop } from '../../js/desk.js';
import { layInstruments } from '../../js/instruments.js';
import { TableLayer } from '../../js/table-layer.js';
import { chartRequest, chartHref, viewYear, entryForAddress, entryForFile } from '../../js/chart-request.js';
import { wireModes } from '../../js/page-modes.js';
import { dissolve, glideTo, glideUpright } from '../../js/passage.js';
import { goTo, keepAddress, placeOf, readPlace, whereabouts } from '../../js/permalink.js';
import { wireLangSelect } from '../../js/lang-select.js';
import * as I18n from '../../js/i18n.js';
import { t } from '../../js/i18n.js';
import { readSeed, normaliseSeed } from '../../js/chart-seed.js';
import { pointerFirstInteractions } from '../../js/map-input.js';
import { loadCatalog, skyOfDate } from '../../js/star-catalog.js';
import { fromFrame } from '../../js/sky-frame.js';
import { precessionMatrixBetween, equatorialBetween } from '../../js/precession.js';
import { cultureAsked, initCulture, getCulture, subscribe as onCulture } from '../../js/sky-culture.js';

// Side effect import: binds the page's one tooltip to [data-gloss] and [data-tip].
import '../../js/glossary-tip.js';
import { StarCanvasLayer } from '../../js/star-layer.js';
import { MagnitudeLegend } from '../../js/mag-legend.js';
import { canvasIdFor, createModes, footprintOf, growthOf, presetSkyMode, isRound } from '../../js/modes.js';
import { candidatePlanes, rankPlanes, scorePlane } from '../../js/fit/planes.js';
import { MapControls, canvasChoices, keepRotation } from '../../js/map-controls.js';
import { ChartMask, canvasesShowing, lineFloor, outlineFor } from '../../js/chart-mask.js';
import { Compare } from '../../js/compare.js';
import { attachChartRaster, setRasterCanvas } from '../../js/sky-raster.js';
import { PointTable, escapeHtml } from '../../js/point-table.js';
import {
  capabilitiesOf,
  modelRow,
  outliersOf,
  pointRows,
  SOLVE_AT,
  solveChart,
  tallyRows,
  writeComparison,
  writeDistortion,
  writeFindings,
  writeSkyResidual,
} from '../../js/solution.js';
import { auditIdentifications, matchMarks, planeIndex, toleranceFor } from '../../js/fit/match.js';
import { skyToPixel, pixelToSky, radiusForPolarDistance } from '../../js/fit/model.js';
import { compareWarps, geoPlaneFor, resolveForWarp, WARP_TYPES } from '../../js/fit/warp.js';
import { GcpDocument, parseDocument } from './doc.js';
import { CandidateFinder, magnitudeBands } from './candidates.js';
import { OverlayLayer } from './overlay-layer.js';
import { EpochRule } from './epoch-rule.js';
import { CandidatePicker } from './panels.js';
import { Alignment, scaleRange } from './align.js';
import { mapDragger } from './map-drag.js';
import { PointTool } from './point-tool.js';
import { residualScale, residualScaleLabel } from './residual-scale.js';
import {
  probeServer,
  writeToDisk,
  download,
  autosave,
  readSnapshots,
  latestWork,
  workIn,
  clearSnapshots,
  putLocalChart,
  getLocalChart,
  fitStamp,
  writeFit,
  readFit,
} from './persist.js';

const HOVER_RADIUS_PX = 9;

const state = {
  // The chart's catalogue row: its title, model families and the stem of every saved file.
  entry: null,
  chart: null,
  // Whether this chart offers the projection model, which is what the alignment block edits.
  gaitu: true,
  // Sky canvases, their controls, and the outline the chart is held to where they warp it.
  modes: null,
  // The sky canvas the canvas button goes to; follows the reader's last choice.
  skyMode: 'aeqd',
  controls: null,
  mask: null,
  // Opening parameters, engraved circles, outer extent and the epoch range.
  geometry: null,
  catalog: null,
  xingguan: null,
  doc: null,
  map: null,
  stars: null,
  overlay: null,
  finder: null,
  rule: null,
  picker: null,
  table: null,
  report: null,
  params: null,
  seed: null,
  align: null,
  tool: null,
  // Which transformation draws, and the whole comparison it was chosen from.
  transformId: 'gaitu',
  comparison: null,
  warpTimer: null,
  // Plane comparison readings; null until a run starts, then partial or complete.
  planes: null,
  // Bumped per plane comparison, so a step from an abandoned run can tell it is stale.
  planeRunToken: 0,
  viewEpoch: 1190,
  selectedId: null,
  server: { writable: false },
  skyOpacity: 1,
  saver: null,
  // What the address asked for, handed on by the switch to the viewer.
  request: null,
};

window.cc = state;

const $ = (id) => document.getElementById(id);

// How long a transient status stands before it starts to fade.
const STATUS_HOLD_MS = 4000;

// MUST equal the .map-status transition in the stylesheet. Use a timer: transitionend never fires
// in a background tab.
const STATUS_FADE_MS = 380;

let _statusTimer = null;

/**
 * The readout in the corner of the map: standing states, and transient outcomes that fade.
 * Retire by timer, since frame callbacks are suspended in a background tab.
 *
 * @param {string} text
 * @param {{transient?: boolean, key?: string}} [o] transient fades by itself; key names a standing
 *        message, so a switch of language can write it again
 */
function status(text, o) {
  const el = $('status');
  clearTimeout(_statusTimer);
  el.classList.remove('is-fading');
  el.textContent = text;
  if (o?.key) el.dataset.i18n = o.key;
  else delete el.dataset.i18n;
  if (!o?.transient || !text) return;
  _statusTimer = setTimeout(() => {
    el.classList.add('is-fading');
    _statusTimer = setTimeout(() => {
      // Emptied too: :empty takes the box out of layout and the live region stops announcing it.
      el.textContent = '';
      el.classList.remove('is-fading');
    }, STATUS_FADE_MS);
  }, STATUS_HOLD_MS);
}

// ---- What this chart supports ----

// Used when the catalogue row declares none; gaitu is wrong for most sheets, a warp never is.

/** Hide the controls this chart has no use for. */
function applyChartCapabilities() {
  const { gaitu, centred } = capabilitiesOf(state.entry, state.plane);
  state.gaitu = gaitu;
  state.centred = centred;

  // A file that recorded a spline reopens on it.
  if (!gaitu && !state.entry.models?.includes(state.transformId) && state.transformId === 'gaitu')
    state.transformId = 'helmert';

  // Keep the alignment block on every chart: without it an unplaced sheet offers wrong candidates.
  // The heading definition says where its numbers came from: the graticule, measured, or guessed.
  const placed = state.geometry.placement.pixels;
  const which = placed ? 'placed' : gaitu ? 'measured' : 'guessed';

  // Set as a key, so applyDOM redraws it on a switch of language.
  $('align-head').dataset.i18nGloss = 'align-' + which;
  $('align-head').dataset.gloss = I18n.gloss($('align-head').dataset.i18nGloss);
  $('circles-row').hidden = state.geometry.circles.length === 0;
  state.overlay.showCircles = state.geometry.circles.length > 0 && $('circles').checked;
}

// ---- Choosing a chart ----

/**
 * The requested chart, or else the catalogue's first row, with a status saying so: a stale
 * bookmark or a cleared local file still lands on a working page.
 */
async function resolveEntry(library) {
  const request = chartRequest();

  // What was actually opened, so the viewer is not handed a request that already fell back.
  state.request = request;
  if (request.kind === 'local') {
    const file = await getLocalChart();

    // The viewer cannot open a local image; the request is passed on so it can say so.
    if (file) return entryForFile(file, URL.createObjectURL(file));
    status(t('studio.chart.no_local'));
    state.request = { kind: 'default' };
    return defaultEntry(library);
  }
  if (request.kind === 'library') {
    const found = chartEntry(library, request.id);
    if (found) return found;
    status(t('studio.chart.no_id', { id: request.id }));
    state.request = { kind: 'default' };
    return defaultEntry(library);
  }
  if (request.kind === 'address') return entryForAddress(request.url, request.mode);
  return defaultEntry(library);
}

/** Go and open a chart, which means going through boot. */
function openChart(request) {
  if (state.doc && state.doc.dirty) {
    offerLeave(request);
    return;
  }
  $('leaving').hidden = true;
  location.search = chartHref(request);
}

/**
 * Ask before leaving unsaved work, in the notice stack. A native confirm can be suppressed by the
 * reader, which would silently lose the ability to change chart.
 */
function offerLeave(request) {
  const bar = $('leaving');
  bar.innerHTML = `${escapeHtml(t('studio.chart.dirty'))}
    <button type="button" id="leaving-go" class="text-btn" data-tip="${escapeHtml(t('tip.discard'))}">${escapeHtml(t('studio.chart.discard'))}</button>
    <button type="button" id="leaving-stay" class="text-btn" data-tip="${escapeHtml(t('tip.stay'))}">${escapeHtml(t('studio.chart.stay'))}</button>`;
  bar.hidden = false;
  $('leaving-go').addEventListener('click', () => {
    location.search = chartHref(request);
  });
  $('leaving-stay').addEventListener('click', () => {
    bar.hidden = true;
    returnFocus();
  });
  $('leaving-go').focus();
}

/** The cartouche and the source leaf. */
function nameChart() {
  const year = state.geometry.fixedEpoch ? state.drawnFor : undefined;
  writeCartouche(state.entry);
  writeColophon(state.entry, state.entry.id === state.subjectId, state.geometry.placement, year);
}

function buildSourcePanel(library) {
  const host = $('chart-library');
  fillChartList(host, library, state.entry);
  if (host.dataset.bound) return;
  host.dataset.bound = '1';
  onChartChosen(host, (id) => openChart({ kind: 'library', id }));

  $('source-url-go').addEventListener('click', () => {
    const url = $('source-url').value.trim();
    if (url) openChart({ kind: 'address', url });
  });
  $('source-url').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('source-url-go').click();
  });

  $('source-file').addEventListener('click', () => $('source-file-input').click());
  $('source-file-input').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (file) useLocalFile(file);
  });
}

/** Park a chosen image where a reload can find it, then reload onto it. */
async function useLocalFile(file) {
  try {
    await putLocalChart(file);
  } catch (e) {
    status(t('studio.chart.unstorable', { message: e.message }));
    return;
  }
  openChart({ kind: 'local' });
}

// ---- The canvases ----

/**
 * Where an image pixel lands on the showing canvas: itself on the chart canvas, out through the
 * sky and the projection on a sky canvas.
 */
function imageToMapFor(mode) {
  if (mode.id === 'chart') return state.chart.imageToMap;
  return (x, y) => {
    const rd = imageToSky(x, y);
    return rd ? mode.project(rd[0], rd[1]) : null;
  };
}

function applyMask(mode) {
  const { entry, chart, geometry, params } = state;
  const round = state.placed && !$('photo').checked && isRound(canvasIdFor(state.plane.law));
  const middle = round ? [params.cx, -params.cy] : null;
  state.mask.set(outlineFor({ entry, chart, mode, geometry, mount: $('mount').checked, middle }));
}

/**
 * Whether the showing canvas is the chart's own. Place, drag and delete control points only
 * there: on a sky canvas the cursor's pixel is not the one the point would be saved at.
 */
function onChart() {
  return !state.mode || state.mode.id === 'chart';
}

// Attached at boot and again by keepRotation on every change of canvas.
function onRotate() {
  state.controls.setRotation(state.map.getView().getRotation());
  rememberView();
}

/** Where the reader had the chart when they last saved, which is worth reopening on. */
function rememberView() {
  if (!state.doc || !state.map) return;
  state.doc.setSettings(
    { view: { mode: state.mode.id, rotation: state.map.getView().getRotation() } },
    { authored: false }
  );
}

function buildMapControls() {
  state.controls = new MapControls($('view-tools'), {
    chart: { id: 'chart', label: t('mode.chart') },
    sky: canvasChoices(state.modes),
    mode: state.mode ? state.mode.id : 'chart',
    onMode: (id) => dissolve(() => setMode(id)),
    showing: canvasesNow,
    uprightLabel: t('map.north'),
    onUpright: () => glideUpright(state.map.getView()),
  });
  state.controls.setRotation(state.map.getView().getRotation());
}

/** The sky canvases the chart comes up on as it is laid now. */
function canvasesNow() {
  const { entry, chart, modes, geometry, viewEpoch } = state;
  return canvasesShowing({ entry, chart, modes, geometry, epoch: viewEpoch, toSky: imageToSky });
}

function setMode(id) {
  const mode = state.modes[id];
  if (!mode || mode === state.mode) return;
  state.mode = mode;
  showCanvas(id);
  applyColours();

  // The source's zoom level is measured on the showing canvas; canvases differ in scale.
  setRasterCanvas(mode);

  keepRotation(state.map, mode.makeView, onRotate);
  if (mode.frame) mode.frame(state.map);
  noteFraming();

  // The chart canvas draws stars through the transformation; a sky canvas moves the chart instead.
  state.stars.setProject(id === 'chart' ? canvasProject : mode.project, { wrapX: mode.wrapX });
  state.overlay.setImageToMap(imageToMapFor(mode));
  applyMask(mode);
  state.controls.setMode(id);
  if (state.picker) state.picker.hide();
  refreshRaster();
  rememberView();
  status('');
}

/**
 * Drop the warped tiles, which are stale after any change of parameters or selected row. Only a
 * sky canvas has any.
 */
function refreshRaster() {
  if (state.mode && state.mode.id !== 'chart') state.chart.source.refresh();
}

// ---- Carrying control points in and out ----

// Widest miss at which a point from a foreign file still takes a catalogue star: above an
// engraver's error, below the star spacing.
const MATCH_TOLERANCE_ARCMIN = 10;

/**
 * The part of the image that is the chart, in image pixels; an exported annotation carries it
 * so other viewers do not drape the mount and titles over the sky.
 */
function chartOutline() {
  // An outline somebody drew outranks one derived from the engraved circles.
  const drawn = state.doc?.settings.mask;
  if (Array.isArray(drawn) && drawn.length >= 3) return drawn;

  const circles = state.geometry.circles;
  if (!circles.length) return null;
  const p = viewParams();
  const radius = radiusForPolarDistance(Math.max(...circles), p);
  if (!Number.isFinite(radius) || radius <= 0) return null;
  const out = [];
  for (let a = 0; a < 360; a += 4) {
    const t = (a * Math.PI) / 180;
    out.push([p.cx + radius * Math.cos(t), p.cy + radius * Math.sin(t)]);
  }
  return out;
}

// Imported lazily: it brings a large schema library that most visits never need.
const annotations = () => import('../../js/annotation.js');

async function exportAnnotation() {
  const points = resolveForWarp(state.doc.toJSON().gcps, state.catalog, state.viewEpoch, state.plane);
  if (!points.length) {
    status(t('studio.export.none'));
    return;
  }
  const { georeferencedMap, toAnnotation } = await annotations();
  const map = georeferencedMap({
    chart: state.chart,
    service: state.entry.service || state.entry.url,
    points,
    mask: chartOutline(),
    transformation: state.transformId,
  });
  download(
    fileFor('annotation'),
    toAnnotation(map, {
      epoch: state.viewEpoch,
      frame: state.params.frame,
      chirality: state.params.chirality,
    })
  );

  // The gaitu model is not in the extension's vocabulary, so a file drawn through it names none.
  const done = state.transformId === 'gaitu' ? 'studio.export.annotation_gaitu' : 'studio.export.annotation';
  status(t(done, { n: points.length }), { transient: true });
}

/**
 * Load the control points published with a chart, only on request: they are one reader's
 * placements. The catalogue row may name a file that does not exist.
 */
async function loadExample() {
  const url = state.entry.example;
  if (!url) return;
  try {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    useDocument(adopted(new GcpDocument({ gcps: json.gcps }, resourceOf(state.entry, state.chart))));
    status(t('studio.example.loaded', { n: json.gcps.length }), { transient: true });

    // Solve on arrival, after the load message, so the fit's outcome is what stays.
    solve();
  } catch (e) {
    status(t('studio.example.failed', { message: e.message }));
  }
}

/**
 * Load a dropped or chosen file: this app's own document, which keeps each point's catalogue
 * identity, or a IIIF Georeference Annotation, which is matched back to the catalogue.
 */
async function importPoints(file) {
  let json;
  try {
    json = JSON.parse(await file.text());
  } catch (e) {
    status(t('studio.import.unreadable', { message: e.message }));
    return;
  }

  try {
    const { fromAnnotation, looksLikeAnnotation } = await annotations();
    const incoming = looksLikeAnnotation(json) ? resolveAnnotation(fromAnnotation(json)) : nativeDocument(json);
    if (!incoming.gcps.length) {
      status(t('studio.import.empty'));
      return;
    }
    useDocument(adopted(new GcpDocument({ gcps: incoming.gcps }, resourceOf(state.entry, state.chart))));
    status(incoming.message);
  } catch (e) {
    status(t('studio.import.failed', { message: e.message }));
  }
}

function nativeDocument(json) {
  const doc = parseDocument(json);
  return { ...doc, message: t('studio.import.points', { n: doc.gcps.length }) };
}

function resolveAnnotation(parsed) {
  // Undo the geo side in the year and frame the file states: a century of precession already
  // exceeds the match tolerance. A foreign file states neither, so the page's own apply.
  const epoch = Number.isFinite(parsed.celestial?.epoch) ? parsed.celestial.epoch : state.viewEpoch;
  const frame = parsed.celestial?.frame || state.params.frame;

  // The finder holds the sky of the year on screen; carry a file from another year across.
  const carry = epoch === state.viewEpoch ? null : precessionMatrixBetween(epoch, state.viewEpoch);
  const gcps = [];
  let missed = 0;
  for (const g of parsed.gcps) {
    // The file's geo side is in the chart's frame; the finder works in equatorial.
    const framed = fromFrame(g.sky[0], g.sky[1], epoch, frame);
    const sky = carry
      ? equatorialBetween(framed[0], framed[1], epoch, state.viewEpoch, carry)
      : { ra: framed[0], dec: framed[1] };
    const hit = state.finder.nearestInSky(sky.ra, sky.dec);
    if (!hit || hit.arcmin > MATCH_TOLERANCE_ARCMIN) {
      missed++;
      continue;
    }
    gcps.push({ hip: hit.hip, resource: g.resource, enabled: true, source: 'hand' });
  }
  const n = gcps.length;
  return {
    gcps,
    message: missed ? t('studio.import.partial', { n, dropped: missed }) : t('studio.import.points', { n }),
  };
}

/** Make a document the one being edited: wire it up and refit, whether booted or imported. */
/**
 * Fill the settings a new document left null from the page. Without this the first solve and
 * draw count as reader edits and raise the unsaved-work confirm.
 */
function adopted(doc) {
  doc.adopt({ epoch: state.viewEpoch, chirality: state.params.chirality, transformation: state.transformId });
  return doc;
}

function useDocument(doc) {
  state.doc = doc;
  state.overlay.setDocument(doc);
  doc.subscribe((_, reason) => {
    // The autosaver is built after the first document.
    if (state.saver) state.saver.schedule();

    // Settings change no point, so nothing needs refitting.
    if (reason === 'settings') return;
    refreshTable();
    state.overlay.changed();
    updateCounts();

    // Every warp row depends on these points; debounced like a drag.
    clearTimeout(state.warpTimer);
    state.warpTimer = setTimeout(() => refreshComparison(), 250);

    // The plane panel must not judge points that moved or were disabled.
    dropPlanes();
  });
  state.report = null;
  refreshTable();
  updateCounts();
  refreshComparison();
  dropPlanes();
}

// ---- The chart's own names ----

/** The file this chart's work is saved as: one name per chart, one per kind of file. */
function fileFor(kind) {
  return `${state.entry.id}.${kind}.json`;
}

/** The image a control point file's pixel coordinates belong to. */
function resourceOf(entry, chart) {
  return {
    id: entry.id,
    service: entry.service || entry.url,
    width: chart.size[0],
    height: chart.size[1],
  };
}

// ---- Boot ----

async function main() {
  // Load the dictionary before any key is resolved, or the key itself shows.
  await I18n.init(I18n.detectLocale());
  I18n.applyDOM();
  status(t('studio.boot.loading'));

  // Which chart is read from the address, so opening another is a reload and boot stays the only
  // path that builds a workbench.
  const library = await loadLibrary();
  const entry = await resolveEntry(library);

  const coming = Promise.all([
    loadCatalog('data/sky/stars.json'),
    fetch('data/sky/xingguan.song.json').then((r) => r.json()),
    fetch('data/sky/constellations.iau.json').then((r) => r.json()),
    fetch('data/sky/lodges.song.json').then((r) => r.json()),
    readSeed(entry),
    probeServer(),
    loadChart(entry).catch((e) => {
      console.error('[chart]', e);
      return null;
    }),
  ]);

  // Put up what needs only the row and the page size while the rest loads.
  state.entry = entry;
  showCanvas('chart', entry);
  writeCartouche(entry);
  const table = new TableLayer();
  table.spread($('map'));

  const [catalog, xingguan, western, lodges, measured, server, chart] = await coming;
  if (!chart) {
    status(t('studio.boot.no_chart'));
    return;
  }
  state.subjectId = defaultEntry(library).id;
  state.drawnFor = entry.epoch ?? measured?.params?.epoch;

  state.catalog = catalog;
  state.xingguan = xingguan;
  state.chart = chart;

  // The plane every warp is fitted in. Never rebuild it under a fitted transformer: stars and sheet
  // would part.
  state.plane = geoPlaneFor(entry);
  state.geometry = normaliseSeed(measured, chart.size, entry);
  state.params = { ...state.geometry.params };
  state.seed = { ...state.geometry.params };

  // A seed file and a pixel placement are both readings of this very plate.
  state.placed = state.geometry.placement.pixels || !!measured;

  // Set before the map is framed: the frame allows for the scale under it and the title over it.
  $('rule').hidden = state.geometry.fixedEpoch;
  nameChart();

  state.server = server;
  const existing = await loadLatest();
  state.doc = new GcpDocument(existing, resourceOf(entry, chart));

  // The reader's saved settings; where the file says nothing the chart's own answer stands.
  const saved = state.doc.settings;

  // A chart of known year is matched only to that year. A year from the viewer is taken only when
  // the file has no epoch, so a link never re-dates somebody's points.
  if (state.entry.epoch) {
    if (Number.isFinite(saved.epoch) && saved.epoch !== state.entry.epoch) saved.placement = null;
    if (Number.isFinite(saved.epoch)) saved.epoch = state.entry.epoch;
  } else if (Number.isFinite(saved.epoch)) state.params.epoch = saved.epoch;
  else if (viewYear() !== null) state.params.epoch = viewYear();
  if (saved.chirality === 1 || saved.chirality === -1) state.params.chirality = saved.chirality;
  if (saved.transformation) state.transformId = saved.transformation;
  state.viewEpoch = state.params.epoch;

  // The file must state the epoch its points were placed against.
  state.doc.adopt({ epoch: state.viewEpoch, chirality: state.params.chirality });

  // The reader's placement outranks the guess derived from the image.
  if (saved.placement) state.params = { ...state.params, ...saved.placement };
  state.skyOf = skyOfDate(catalog);
  state.western = western;
  state.finder = new CandidateFinder(catalog, xingguan, state.skyOf, western);
  state.finder.culture = initCulture(entry.culture, readPlace().sky);

  const model = { current: () => viewParams() };
  state.modes = createModes(chart, model, state.geometry, entry);
  const mode = state.modes.chart;
  state.mode = mode;
  state.skyMode = presetSkyMode(entry);

  // OpenLayers reprojects the chart through the selected transformation; registered once, and
  // another row swaps the functions only.
  attachChartRaster(
    { forward: skyToImage, inverse: imageToSky },
    [state.params.cx, -state.params.cy],
    Object.values(state.modes).filter((m) => m.warpsChart)
  );
  setRasterCanvas(state.modes[state.skyMode]);

  const growth = () => growthOf(state.map.getView());
  state.stars = new StarCanvasLayer({
    catalog,
    project: canvasProject,
    year: state.viewEpoch,
    magLimit: 5.5,
    mono: false,
    growth,
  });
  state.overlay = new OverlayLayer({
    catalog,
    ...figuresOf(),
    lodges: lodges.lodges,
    edges: western.edges,
    sky: state.skyOf,
    params: viewParams,
    skyToImage: (ra, dec) => skyToImage(ra, dec),
    imageToMap: chart.imageToMap,
    circles: state.geometry.circles,
    decFloor: lineFloor(entry, state.geometry),
    growth,
  });
  state.overlay.setDocument(state.doc);

  state.map = new OLMap({
    target: 'map',
    layers: [chart.layer, state.stars, state.overlay],
    view: mode.makeView(),
    // OpenLayers' rotate control is off: the page has its own.
    controls: defaultControls({ attribution: false, rotate: false, zoomOptions: { target: $('view-tools') } }),
    interactions: pointerFirstInteractions(),
  });
  frameWhenSized(mode);
  state.map.on('change:size', () => state.mode.holdZoom?.(state.map));
  state.mask = new ChartMask(chart.layer);
  $('mount-row').hidden = !(state.entry.sheet || (state.placed && isRound(canvasIdFor(state.plane.law))));
  applyMask(mode);

  // The arrow taper is relative to the opening view, since image sizes differ widely.
  state.overlay.taperReference = state.map.getView().getResolution();

  // One dragger for two tools; bindPointer decides which takes a press.
  const dragger = mapDragger(state.map, chart);
  state.align = new Alignment(dragger, {
    read: () => state.params,
    apply: (params, live) => setParams(params, live),
    say: status,
    target: state.map.getTargetElement(),
    seedS: state.seed.s,
  });
  state.tool = new PointTool(dragger, {
    enabled: () => !state.align.armed,
    doc: () => state.doc,
    overlay: state.overlay,
    hitTest: (x, y) => state.overlay.hitTest(x, y),
    onSelect: (id) => select(id),
    say: status,
    label: (id) => {
      const point = state.doc.byId(id);
      return point ? state.finder.label(point.hip) : t('studio.point');
    },
  });
  bindPointer(state.map);
  state.compare = new Compare({
    map: state.map,
    host: $('field'),
    bar: $('compare-marks'),
    // Restore the slider's opacity, not full.
    hideSky: (on) => setSkyOpacity(on ? 0 : Number($('sky-opacity').value) / 100),
  });

  state.finder.refresh(state.viewEpoch, skyToImage, state.params.s);

  // The star discs change size with zoom, so the canvas needs a magnitude key.
  state.legend = new MagnitudeLegend($('legend-slot'), {
    title: t('legend.mag'),
  });
  const sizeLegend = () => state.legend.setZoom(state.map.getView().getZoom() ?? 3, growth());
  sizeLegend();

  // Asked of the map, because every canvas brings a view of its own.
  state.map.on('postrender', sizeLegend);

  buildUi();

  // buildUi made elements that carry keys, so scan again.
  I18n.applyDOM();
  buildSourcePanel(library);
  applyChartCapabilities();

  // Hand the viewer the epoch the points are matched against.
  wireModes({ page: 'studio', request: state.request, year: () => state.viewEpoch, place: linkedPlace });

  // Only after the chart's capabilities have settled the transformation.
  state.doc.adopt({ transformation: state.transformId });

  buildMapControls();
  state.map.getView().on('change:rotation', onRotate);
  wireLangSelect();
  wireDrop($('chart-pick'), $('chart-picker'), () => state.journal?.open(null));
  wireCleanDesk($('desk'), $('desk-exit'));
  Object.assign(
    state,
    layInstruments({
      map: state.map,
      table,
      library,
      entry,
      chart,
      catalog,
      mode: () => state.mode,
      mount: () => $('mount').checked,
      params: viewParams,
      toSky: () => (onChart() ? (x, y) => imageToSky(x, -y) : state.mode.skyAt),
      apex: () => {
        if (!onChart()) return isRound(state.mode.id) ? [0, 0] : null;
        const drawn = !activeRow() && isRound(canvasIdFor(state.plane.law));
        return drawn ? [state.params.cx, -state.params.cy] : null;
      },
      known: () => !onChart() || state.placed || !!activeRow() || !!state.report,
      lodges: lodges.lodges,
      sky: state.skyOf,
      year: () => state.viewEpoch,
      onOpen: (id) => openChart({ kind: 'library', id }),
    })
  );

  // Left column and journal can meet on a narrow page; the last opened stays.
  $('spine').addEventListener('click', clearForJournal);

  // The ring already says which meridian is which, so the grid inside it only names its parallels.
  state.overlay.ringed = () => state.graduation.dial() !== null;

  // applyDOM redraws what is keyed; rebuild the parts built in JS and rewrite the readouts.
  I18n.subscribe(() => {
    I18n.applyDOM();
    buildSourcePanel(library);
    nameChart();
    applyChartCapabilities();
    state.controls.remove();
    buildMapControls();
    state.legend.setTitle(t('legend.mag'));
    renderComparison();
    renderPlanes();

    // Its candidates carry their names in the language they were listed in.
    if (state.picker.open) closePicker();
    refreshTable();
    applyCulture();
    updateCounts();
    showMode();
    if (state.report) showFit(state.report);
    state.rule.draw();
    syncAlign();
  });
  refreshTable();
  applyCulture();
  onCulture(() => applyCulture());
  applyColours();

  // Reopen where the reader left off, by the same entry points a click takes.
  if (canvasesNow().has(saved.view?.mode)) setMode(saved.view.mode);
  if (Number.isFinite(saved.view?.rotation)) state.map.getView().setRotation(saved.view.rotation);

  // A place in the address outranks the saved view.
  const place = readPlace();
  if (place.canvas === 'chart' || canvasesNow().has(place.canvas)) setMode(place.canvas);
  goTo(state.map.getView(), state.mode.id, place);
  state.map.on('moveend', touchAddress);
  onCulture(touchAddress);

  state.saver = autosave(state.entry.id, () => state.doc);
  useDocument(state.doc);

  showMode();

  // A kept solve is used only if its stamp matches the points and sky on screen.
  const kept = await readFit(state.entry.id, stampNow());
  if (kept) applyReport(kept);

  // Points that came back are counted on their drawing and listed in their leaf.
  if (workIn(state.doc)) status('');
  else status(t('studio.boot.empty'), { key: 'studio.boot.empty' });
  updateCounts();
}

// ---- The transformation in force ----

/**
 * Of-date sky to image pixels through the selected transformation. Stars, figures, circles and
 * candidate ranking must all go through here.
 */
function skyToImage(ra, dec) {
  const active = activeRow();
  if (active) {
    try {
      // Turn equatorial into the chart's frame and projection here.
      const out = active.transformer.transformToResource(state.plane.fromSky(ra, dec, viewParams().epoch));
      return Number.isFinite(out[0]) && Number.isFinite(out[1]) ? out : null;
    } catch {
      return null;
    }
  }

  // The chart's own plane: the four alignment numbers are a similarity on whichever it is.
  return skyToPixel(ra, dec, viewParams(), state.plane);
}

/** The same, in the map's coordinates, which are the image's with y running the other way. */
/** Image pixels back to the sky through the selected transformation; mirrors skyToImage. */
function imageToSky(x, y) {
  const active = activeRow();
  if (active) {
    try {
      const geo = active.transformer.transformToGeo([x, y]);
      return state.plane.toSky(geo[0], geo[1], viewParams().epoch);
    } catch {
      return null;
    }
  }
  return pixelToSky(x, y, viewParams(), state.plane);
}

function canvasProject(ra, dec) {
  const px = skyToImage(ra, dec);
  return px ? [px[0], -px[1]] : null;
}

/** The fitted warp that is drawing, or null when the projection model is. */
function activeRow() {
  if (state.transformId === 'gaitu') return null;
  const row = state.comparison?.rows.find((r) => r.type === state.transformId);
  return row && row.available && row.transformer ? row : null;
}

/**
 * Which tool takes a press: alignment if armed, then the point tool on a marker, else
 * OpenLayers pans.
 */
function bindPointer(map) {
  const viewport = map.getViewport();
  viewport.addEventListener('pointerdown', (ev) => {
    if (!onChart()) return;
    if (state.align.onPointerDown(ev)) return;
    state.tool.onPointerDown(ev, map.getEventPixel(ev));
  });
  viewport.addEventListener('contextmenu', (ev) => {
    if (!onChart()) return;
    state.tool.onContextMenu(ev, map.getEventPixel(ev), state.picker.open, closePicker);
  });
}

/**
 * Wake everything that caches pixels after the transformation moved: star layer, candidate
 * finder and reprojected sky tiles. Every change to the transformation must end here.
 *
 * @param {boolean} [live] mid gesture, redraw only what is on screen
 */
function retarget({ live = false } = {}) {
  // On a sky canvas the stars stay on the sky and the sheet moves.
  state.stars.setProject(onChart() ? canvasProject : state.mode.project, { wrapX: state.mode.wrapX });
  state.overlay.changed();
  if (live) return;
  showResiduals();

  // One transform per catalogue star, so skipped during a drag and an epoch scrub.
  state.finder.refresh(state.viewEpoch, skyToImage, state.params.s);
  refreshRaster();
}

/** The only place the placement changes. */
function setParams(params, live) {
  state.params = params;
  retarget({ live });
  if (!live) {
    syncAlign();
    rememberPlacement();
  }
}

/**
 * Save where the reader put the sheet: centre, scale, rotation and mirror, the parameters of the
 * model's null hypothesis. Call at gesture end, not per pointer move.
 */
function rememberPlacement() {
  const { cx, cy, s, phi0 } = state.params;
  state.doc.setSettings({ placement: { cx, cy, s, phi0 } });
}

// ---- The comparison ----

/**
 * The shallow pass fits the selected row only, cheap enough to follow every edit; the full pass
 * runs when the reader solves.
 *
 * @param {boolean} [full] fit every family and score it out of sample
 */
function refreshComparison(full = false) {
  // Planes are scored at one year and one handedness.
  if (state.planes && state.planes.stamp !== stampNow()) dropPlanes();
  const gcps = state.doc.toJSON().gcps;
  const enabled = gcps.filter((g) => g.enabled !== false);
  if (enabled.length < 2) {
    state.comparison = null;
    renderComparison();
    retarget();
    return;
  }
  const epoch = state.viewEpoch;

  // Both families must get the same chirality, or a warp fits a reflection of the chart.
  const types = WARP_TYPES.map((t) => t.id).filter((id) => full || id === state.transformId);
  const comparison = compareWarps(gcps, catalogOf(), {
    epoch,
    chirality: state.params.chirality,
    plane: state.plane,
    types,
    crossValidate: full,
  });

  // The table keeps all rows: an unfitted row reads pending, never a stale number.
  comparison.rows = WARP_TYPES.map(
    (spec) =>
      comparison.rows.find((r) => r.type === spec.id) || {
        type: spec.id,
        dof: spec.dof,
        minimum: spec.minimum,
        count: enabled.length,
        available: false,
        pending: true,
      }
  );
  if (state.gaitu) {
    const { catalog, plane, params, report } = state;
    comparison.model = modelRow(gcps, { catalog, plane, params, report, epoch });
  }
  state.comparison = comparison;
  renderComparison();

  // Must follow the assignment above: retarget reads the row through activeRow.
  retarget();
}

const catalogOf = () => state.catalog;

function renderComparison() {
  writeComparison($('transforms'), state.comparison, state.transformId, (id) => dissolve(() => useTransform(id)));
}

// ---- Plane comparison ----

// The fewest points the planes can be told apart by.
const PLANES_AT = 3;

// The one mark in the table, on every plane that no other is clearly better than.
const TICK = '<svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M2 6.5 5 9.5 10 3" /></svg>';

/**
 * Score the current points in every law, one law per timer tick so the page can breathe. Use a
 * timer: frame callbacks are suspended in a background tab. Read only: no law is adopted.
 */
function runPlaneComparison() {
  const gcps = state.doc.toJSON().gcps.filter((g) => g.enabled !== false);
  if (gcps.length < PLANES_AT) return;
  const queue = candidatePlanes(state.entry, footprintOf(state.entry, state.geometry));
  const total = queue.length;
  const done = [];
  const options = { entry: state.entry, epoch: state.viewEpoch, chirality: state.params.chirality };
  const stamp = stampNow();
  state.planes = { done, total, stamp, running: true };
  renderPlanes();

  // Claim the run so a stale one stops.
  const token = (state.planeRunToken += 1);
  const step = () => {
    if (state.planeRunToken !== token) return;
    const candidate = queue.shift();
    if (!candidate) {
      state.planes = { done, total, stamp, running: false, ...rankPlanes(done) };
      renderPlanes();
      return;
    }
    done.push(scorePlane(candidate, gcps, catalogOf(), options));
    renderPlanes();

    // Chrome clamps a zero-delay timer to about 1 s in a hidden tab, so run straight on there.
    if (document.hidden) step();
    else setTimeout(step, 0);
  };
  setTimeout(step, 0);
}

/** Empty the plane residuals and stop a running comparison from refilling them. */
function dropPlanes() {
  state.planes = null;
  state.planeRunToken += 1;
  renderPlanes();
}

/** Every plane, residuals blank until asked for. */
function renderPlanes() {
  const p = state.planes;
  const enough = state.doc.enabled.length >= PLANES_AT;
  const button = $('planes-run');
  button.hidden = !enough || !!(p && !p.running);
  button.disabled = !!p?.running;
  button.textContent = p?.running
    ? t('studio.planes.working', { done: String(p.done.length), total: String(p.total) })
    : t('studio.planes.run');

  const leading = p?.leading ?? [];
  const best = escapeHtml(I18n.gloss(leading.length > 1 ? 'planes-tied' : 'planes-best'));
  const tick = `<span class="plane-best" role="img" aria-label="${best}" data-tip="${best}">${TICK}</span>`;
  const body = candidatePlanes(state.entry, footprintOf(state.entry, state.geometry))
    .map((plane) => {
      const r = p?.done.find((row) => row.law === plane.law);

      // Through canvasIdFor, so table and projection menu name a law alike.
      const law = 'mode.' + canvasIdFor(plane.law);
      const term = (key) => `<span data-gloss="${escapeHtml(t(key + '.tip'))}">${escapeHtml(t(key))}</span>`;
      const declared = plane.declared
        ? ` class="is-selected" data-tip="${escapeHtml(I18n.gloss('planes-declared'))}"`
        : '';
      const rigid = Number.isFinite(r?.rigidArcmin) ? r.rigidArcmin.toFixed(1) : '';
      const freest = r?.available ? r.bestArcmin.toFixed(1) : escapeHtml(r?.reason || '');
      return `<tr${declared}>
        <td>${term(law)}${leading.some((row) => row.law === plane.law) ? tick : ''}</td>
        <td class="ta-right">${rigid}</td>
        <td class="ta-right">${freest}</td>
      </tr>`;
    })
    .join('');
  const table = `<table class="points planes">
      <thead><tr><th class="ta-left"${I18n.glossAttr('plane')}>${escapeHtml(t('studio.planes.law'))}</th>
      <th class="ta-right"${I18n.glossAttr('planes-rigid')}>${escapeHtml(t('studio.planes.rigid'))}</th>
      <th class="ta-right"${I18n.glossAttr('planes-freest')}>${escapeHtml(t('studio.planes.best'))}</th></tr></thead>
      <tbody>${body}</tbody></table>`;
  $('planes').innerHTML = table + (enough ? '' : `<p class="note">${escapeHtml(t('studio.planes.empty'))}</p>`);
}

/** Switch what draws. Everything derived from the transformation follows in one place. */
function useTransform(id) {
  state.transformId = id;

  // Only the selected row is kept fitted, so fit a pending one before anything draws through it.
  if (id !== 'gaitu' && state.comparison?.rows.find((r) => r.type === id)?.pending) refreshComparison();
  state.overlay.setImageToMap(imageToMapFor(state.mode));
  retarget();
  renderComparison();
  state.doc.setSettings({ transformation: id });
}

/** Draw the drawing row's residual arrows, normalised by that row's own scatter. */
function showResiduals() {
  const c = state.comparison;
  const row = c ? (state.transformId === 'gaitu' ? c.model : c.rows.find((r) => r.type === state.transformId)) : null;
  if (!row || !row.available) {
    state.overlay.setResiduals(null);

    // A reading that belongs to a row goes when the row does.
    writeDistortion(null);
    return;
  }
  const rms = row.rmsPx || 1;
  state.overlay.setResiduals(
    row.residuals.map((r) => ({ ...r, normalised: Math.hypot(r.dx, r.dy) / (rms * Math.SQRT2) }))
  );
  writeSkyResidual(row, {
    points: state.centred && state.comparison?.points,
    params: viewParams(),
    plane: state.plane,
  });
  writeDistortion(row);
}

/** The panel follows the parameters, whether a slider, a drag or a solve moved them. */
function syncAlign() {
  const p = state.params;

  // The slider's range depends on this chart's opening scale.
  const [sMin, sMax] = scaleRange(state.seed.s);
  $('align-s').min = String(sMin.toFixed(2));
  $('align-s').max = String(sMax.toFixed(2));
  $('align-phi0').value = String(p.phi0.toFixed(1));
  $('align-phi0-out').textContent = `${p.phi0.toFixed(1)}°`;
  $('align-s').value = String(p.s.toFixed(2));

  // The ratio to the opening scale shows how far the reader has moved from it.
  $('align-s-out').textContent = `${p.s.toFixed(2)} px/°`;
  $('align-mirror').checked = p.chirality < 0;
  $('align-centre').textContent = t('studio.align.centre', { x: Math.round(p.cx), y: Math.round(p.cy) });
}

/**
 * Fit the view to the engraved disc once the map has a size: View.fit on a zero-sized map, as in a
 * page built while hidden, leaves the view buried at the pole.
 */
function frameWhenSized(mode) {
  const size = state.map.getSize();
  if (size && size[0] > 0 && size[1] > 0) {
    mode.frame(state.map);
    noteFraming();
    return;
  }
  const once = () => {
    const now = state.map.getSize();
    if (!now || now[0] === 0 || now[1] === 0) return;
    state.map.un('change:size', once);
    mode.frame(state.map);
    noteFraming();
  };
  state.map.on('change:size', once);
}

/** Remember where framing a canvas left the map, which an address has no need to say. */
function noteFraming() {
  state.framed = whereabouts(state.map.getView(), state.mode.id);
}

/** Where the map stands and whose sky is on it, for the address and for the way to the viewer. */
function linkedPlace() {
  return { ...placeOf(state.map.getView(), state.mode.id, state.framed), sky: cultureAsked(state.entry.culture) };
}

// The year is taken up only where the control points have none.
const touchAddress = keepAddress(() => {
  const year = state.viewEpoch === state.geometry.params.epoch ? undefined : state.viewEpoch;
  return chartHref(state.request, { year, place: linkedPlace() });
});

function viewParams() {
  return { ...state.params, epoch: state.viewEpoch };
}

async function loadExisting() {
  // A writable server has listed existing files. On the published site nothing loads unasked.
  if (!state.server.writable) return null;
  if (!state.server.existing.includes(fileFor('gcps'))) return null;
  try {
    const resp = await fetch(`data/examples/${fileFor('gcps')}`, { cache: 'no-store' });
    if (resp.ok) return parseDocument(await resp.json());
  } catch {
    // No control point file yet: the normal state.
  }
  return null;
}

/**
 * The browser's unsaved copy where it holds more than the file, else the file. Chosen before the
 * document is built, so both are read by one path.
 */
async function loadLatest() {
  const [file, ring] = await Promise.all([loadExisting(), readSnapshots(state.entry.id)]);
  const left = latestWork(ring);
  return workIn(left) > workIn(file) ? left : file;
}

// ---- Interface ----

function buildUi() {
  state.picker = new CandidatePicker($('field'), {
    label: (candidate) => state.finder.label(candidate.hip),
    onPick: (candidate) => {
      state.doc.add(candidate.hip, state.pendingImage);
      closePicker();
    },
    onMark: () => {
      state.doc.addMark(state.pendingImage);
      closePicker();
      nudgeMatch();
    },
    onCancel: closePicker,
    onHover: (candidate) => state.overlay.setCandidateHover(candidate ? candidate.hip : null),
    onSearch: (query) => state.finder.search(query, state.pendingImage, new Set(state.doc.gcps.map((g) => g.hip))),
  });

  state.table = new PointTable($('table'), {
    onSelect: (id) => select(id),
    onHover: (id) => state.overlay.setHover(id),
    onToggle: (id) => state.doc.toggle(id),
    onRemove: (id) => state.doc.remove(id),
  });

  state.rule = new EpochRule($('epoch-rule'), {
    drawn: () => state.viewEpoch,
    onScrub: (year) => {
      state.viewEpoch = year;
      touchAddress();
      state.doc.setSettings({ epoch: year });
      state.stars.setYear(year);
      state.overlay.changed();

      // Warps are fitted at one epoch, so refit after a scrub. Debounced; the refit also wakes the
      // star layer and finder.
      clearTimeout(state.warpTimer);
      state.warpTimer = setTimeout(() => refreshComparison(), 250);
    },
  });

  state.map.on('click', onMapClick);
  state.map.on('pointermove', (ev) => {
    if (ev.dragging) return;
    const id = state.overlay.hitTest(ev.pixel[0], ev.pixel[1]);
    state.overlay.setHover(id);

    // Markers are hit-tested on screen, on every canvas; naming a bare star needs chart pixels.
    if (id) nameStarUnder(ev, id);
    else if (onChart()) nameStarUnder(ev, null);
    else state.overlay.setStarHover(null);

    // Left empty while aligning: an inline cursor would override the stylesheet's.
    const point = id ? 'grab' : onChart() ? 'crosshair' : '';
    state.map.getTargetElement().style.cursor = state.align.armed ? '' : point;
  });

  // Clear the hover plate when the cursor leaves.
  state.map.getViewport().addEventListener('pointerleave', () => {
    state.overlay.setStarHover(null);
    state.overlay.setHover(null);
  });

  $('solve').addEventListener('click', solve);
  $('points-solve').addEventListener('click', solve);
  $('points-match').addEventListener('click', matchTheMarks);
  $('save').addEventListener('click', save);
  $('points-discard').addEventListener('click', discardPoints);
  $('points-restore').addEventListener('click', restorePoints);
  $('planes-run').addEventListener('click', runPlaneComparison);
  for (const [id, shows] of [
    ['lines', 'showLines'],
    ['bounds', 'showBounds'],
    ['lodges', 'showLodges'],
    ['residuals', 'showResiduals'],
    ['circles', 'showCircles'],
    ['graticule', 'showGraticule'],
  ]) {
    onSwitch(id, (on) => {
      state.overlay[shows] = on;
      state.overlay.changed();
    });
  }
  onSwitch('mono', showMono);
  onSwitch('photo', (on) => {
    showPhoto(on);
    applyColours();
    applyMask(state.mode);
    state.chart.layer.changed();
    state.map.render();
  });
  onSwitch('mount', () => {
    applyMask(state.mode);
    state.chart.layer.changed();
  });

  // Separate opacities, so the engraving and the model's stars can each be seen alone.
  $('rubbing-opacity').addEventListener('input', (e) => {
    const v = Number(e.target.value) / 100;
    state.chart.layer.setOpacity(v);
    $('rubbing-opacity-out').textContent = `${e.target.value}%`;
  });
  $('sky-opacity').addEventListener('input', (e) => {
    const v = Number(e.target.value) / 100;
    setSkyOpacity(v);
    $('sky-opacity-out').textContent = `${e.target.value}%`;
  });
  $('exaggeration').addEventListener('input', (e) => {
    state.overlay.exaggeration = Number(e.target.value);
    showExaggeration();
    state.overlay.changed();
  });

  // Follow the view property: render events do not fire in a background tab.
  state.map.getView().on('change:resolution', showExaggeration);

  // The markup states each control's default; fire input so the map reads it.
  for (const id of ['rubbing-opacity', 'sky-opacity', 'exaggeration', 'maglimit']) {
    $(id).dispatchEvent(new Event('input'));
  }
  for (const id of ['lines', 'lodges', 'bounds', 'residuals', 'circles', 'graticule']) {
    $(id).dispatchEvent(new Event('change'));
  }
  showMono(false);
  $('maglimit').addEventListener('input', (e) => {
    const mag = Number(e.target.value) / 10;
    state.stars.setMagLimit(mag);
    $('maglimit-out').textContent = mag.toFixed(1);
  });

  $('align-arm').addEventListener('click', () => armAlign(!state.align.armed));
  $('align-phi0').addEventListener('input', (e) => state.align.setAzimuth(Number(e.target.value)));
  $('align-s').addEventListener('input', (e) => state.align.setScale(Number(e.target.value)));
  $('align-mirror').addEventListener('change', (e) => {
    state.align.setMirrored(e.target.checked);

    // A pasted or dropped chart has no catalogue row, so the document holds this.
    state.doc.setSettings({ chirality: e.target.checked ? -1 : 1 });
    refreshComparison();
  });
  $('points-json').addEventListener('click', () => {
    download(fileFor('gcps'), state.doc.toJSON());
    status(t('studio.save.exported'), { transient: true });
  });
  $('points-annotation').addEventListener('click', exportAnnotation);

  // Hidden until the example file is known to exist.
  $('points-example').hidden = true;
  $('points-example').addEventListener('click', loadExample);
  if (state.entry.example) {
    fetch(state.entry.example, { method: 'HEAD' })
      .then((resp) => {
        $('points-example').hidden = !resp.ok;
      })
      .catch(() => {});
  }
  $('points-local').addEventListener('click', () => $('points-file').click());
  for (const [button, menu] of [
    ['points-load', 'points-sources'],
    ['points-export', 'points-formats'],
  ]) {
    const show = wireDrop($(button), $(menu));
    $(menu).addEventListener('click', () => show(false));
  }

  // With no example, go straight to the file dialog.
  $('points-load').addEventListener('click', () => {
    if ($('points-example').hidden) $('points-local').click();
  });
  $('points-file').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];

    // Cleared so choosing the same file again still fires change.
    e.target.value = '';
    if (file) importPoints(file);
  });

  // Refuse both default handlers, or the browser navigates to the dropped file.
  const field = $('field');
  for (const type of ['dragover', 'dragenter']) {
    field.addEventListener(type, (e) => {
      e.preventDefault();
      field.classList.add('is-dropping');
    });
  }
  for (const type of ['dragleave', 'drop']) {
    field.addEventListener(type, () => field.classList.remove('is-dropping'));
  }
  field.addEventListener('drop', (e) => {
    e.preventDefault();
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!file) return;

    // Decide by MIME type, not name: an image is a chart, anything else is points.
    if (file.type.startsWith('image/')) useLocalFile(file);
    else importPoints(file);
  });

  $('align')
    .querySelector('[data-close]')
    .addEventListener('click', () => armAlign(false));
  $('align-reset').addEventListener('click', () => {
    setParams({ ...state.seed, epoch: state.params.epoch }, false);
  });
  syncAlign();

  addEventListener('keydown', onKey);
}

/** Put focus back on the map when a popover closes, for its arrow keys and shortcuts. */
function returnFocus() {
  const map = state.map.getTargetElement();
  if (document.activeElement === document.body || map.contains(document.activeElement)) map.focus();
}

/** Whether whatever is open under the title lies over the open leaf of the journal. */
function meetsJournal() {
  const leaf = $('journal').getBoundingClientRect();
  return [state.picker.el, $('align')].some((el) => {
    const box = el.getBoundingClientRect();
    return box.width && leaf.width && box.right > leaf.left && box.bottom > leaf.top;
  });
}

/** Put away what is open on the left where an open leaf would lie over it. */
function clearForJournal() {
  if (!meetsJournal()) return;
  if (state.picker.open) closePicker();
  armAlign(false);
}

function armAlign(on) {
  if (on && state.picker.open) closePicker();
  state.align.setArmed(on);
  const button = $('align-arm');
  button.setAttribute('aria-pressed', String(on));
  $('align').hidden = !on;
  if (on && meetsJournal()) state.journal.open(null);
}

/**
 * Name the catalogue star under the cursor. The tolerance is in screen pixels, since image pixels
 * per screen pixel vary with zoom; a control point under the cursor wins.
 */
function nameStarUnder(ev, gcpId) {
  if (gcpId) {
    nameGcpUnder(gcpId);
    return;
  }
  const radius = HOVER_RADIUS_PX * state.map.getView().getResolution();
  const image = state.chart.mapToImage(ev.coordinate[0], ev.coordinate[1]);
  const star = state.finder.nearest(image, radius);
  if (!star) {
    state.overlay.setStarHover(null);
    return;
  }
  const at = state.map.getPixelFromCoordinate(state.chart.imageToMap(star.predicted[0], star.predicted[1]));
  if (!at) return;
  const mag = Number.isFinite(star.mag) ? ` ${t('studio.star.magnitude', { mag: star.mag.toFixed(1) })}` : '';
  state.overlay.setStarHover({ x: at[0], y: at[1], text: `${state.finder.label(star.hip)}${mag}`, ring: 7 });
}

/** Name a control point's star on the same plate the catalogue hover uses. */
function nameGcpUnder(id) {
  const point = state.doc.byId(id);
  const at = state.overlay.screenOf(id);
  if (!point || !at) {
    state.overlay.setStarHover(null);
    return;
  }
  const disabled = point.enabled ? '' : ` ${t('studio.point.disabled')}`;
  state.overlay.setStarHover({ x: at[0], y: at[1], text: `${state.finder.label(point.hip)}${disabled}` });
}

/** At once when the page sets a switch, by a dissolve when a reader does. */
function onSwitch(id, set) {
  $(id).addEventListener('change', (ev) => {
    const { checked } = ev.target;
    if (ev.isTrusted) dissolve(() => set(checked));
    else set(checked);
  });
}

function showMono(on) {
  $('mono').checked = on;
  state.stars.setMono(on);
  state.legend.setMono(on);
}

function applyColours() {
  state.overlay.setColours({
    gcp: token('--gcp'),
    accent: token('--accent'),
    accent2: token('--accent-2'),
    spark: token('--spark'),
    danger: token('--danger'),
    hair: token('--hair'),
    ink: token('--field-ink'),
    inkNote: token('--field-ink'),
    ink3: token('--ink-3'),
    star: token('--star'),
    ground: token('--field'),
    halo: token('--halo'),
    rim: token('--rim'),
  });
}

// ---- Matching ----

/** The one way out of the picker, taking its marks off the chart. */
function closePicker() {
  state.picker.hide();
  state.overlay.setPending(null);
  state.overlay.setCandidates(null);
  state.pendingImage = null;
  returnFocus();
}

function onMapClick(ev) {
  if (!onChart()) return;

  // Armed alignment and marker drags also arrive as clicks; ignore them.
  if (state.align.armed || state.tool.consumeDrag()) return;
  const hit = state.overlay.hitTest(ev.pixel[0], ev.pixel[1]);
  if (hit) {
    select(hit);
    return;
  }
  const image = state.chart.mapToImage(ev.coordinate[0], ev.coordinate[1]);
  state.pendingImage = image;
  state.overlay.setPending(image);
  const taken = new Set(state.doc.gcps.map((g) => g.hip));

  // The star layer's magnitude limit, so only plotted stars are offered.
  const candidates = state.finder.near(image, taken, state.stars.magLimit);
  state.overlay.setCandidates(candidates);
  const lift = state.picker.show(candidates, ev.pixel);
  if (lift) {
    const [width, height] = state.map.getSize();
    glideTo(state.map.getView(), state.map.getCoordinateFromPixel([width / 2, height / 2 + lift]));
  }
  if (meetsJournal()) state.journal.open(null);
}

function select(id) {
  state.selectedId = id;
  state.overlay.setSelected(id);
  state.table.setSelected(id);
  const point = state.doc.byId(id);
  if (!point) return;
  glideTo(state.map.getView(), state.chart.imageToMap(point.resource[0], point.resource[1]));
}

/** Go to the next point. False past the last one, where Tab goes on to the instruments. */
function step(delta) {
  const { gcps } = state.doc;
  const index = gcps.findIndex((g) => g.id === state.selectedId);
  const next = index < 0 && delta < 0 ? gcps.length - 1 : index + delta;
  if (!gcps[next]) return false;
  select(gcps[next].id);
  return true;
}

// ---- Solve ----

/** The stamp of every input a solve reads; a kept solve is checked against it. */
function stampNow() {
  const { models, projection } = state.entry;
  return fitStamp(state.doc.toJSON().gcps, state.viewEpoch, state.params.chirality, { models, projection });
}

/** Points only: another year does not outdate an answer. */
const pointsStamp = () => fitStamp(state.doc.toJSON().gcps, 0, 0, {});

/** Take a solve as the answer, whether just computed or restored. */
function applyReport(report) {
  state.report = report;
  state.answered = pointsStamp();
  state.params = report.params;
  state.viewEpoch = report.epoch.estimate;
  touchAddress();
  state.doc.setSettings({ epoch: state.viewEpoch }, { authored: false });

  // setYear only reprecesses; the refit below moves the stars onto the solved projection.
  state.stars.setYear(state.viewEpoch);
  state.rule.setReport(report);
  state.rule.setCursor(state.viewEpoch);
  syncAlign();

  // The full comparison runs only once there is an answer.
  refreshComparison(true);
  refreshTable();
  showFit(report);
  auditAfterSolve();
}

/**
 * Warn about matches that the solved epoch makes geometrically doubtful, since precession moves
 * stars by degrees. Report only, never correct: the point may be the finding.
 */
function auditAfterSolve() {
  if (!state.doc.gcps.length) return;
  try {
    const index = planeIndex(state.catalog, state.plane, state.viewEpoch, {
      magLimit: state.stars.magLimit,
      footprint: state.entry?.footprint,
    });
    const rows = auditIdentifications(state.doc.toJSON().gcps, index, state.params, {
      toleranceDeg: toleranceFor(index),
      bands: magnitudeBands(),
    });
    const disputed = rows.filter((r) => !r.agrees && r.nearestHip !== null);
    if (disputed.length) console.info('[audit] geometry disagrees on', disputed);
  } catch (e) {
    console.warn(e);
  }
}

function solve() {
  const points = state.doc.enabled;
  if (points.length < SOLVE_AT) {
    status(t('studio.solve.too_few'));
    return;
  }
  status(t('studio.solve.working'));

  // Defer so the status paints before the solve blocks. Use a timer: frame callbacks are
  // suspended in a background tab.
  setTimeout(() => {
    try {
      const { gcps } = state.doc.toJSON();
      const { catalog, params, geometry, plane, gaitu, centred, viewEpoch: epoch } = state;
      const report = solveChart({ gcps, catalog, params, geometry, plane, gaitu, centred, epoch });

      // The button hides once answered; keep the keyboard focus somewhere.
      if (document.activeElement === $('points-solve')) $('points-export').focus();
      applyReport(report);
      if ($('journal').hidden) {
        state.journal.open('solve');
        clearForJournal();
      }
      writeFit(state.entry.id, stampNow(), report);
    } catch (e) {
      console.error(e);
      status(t('studio.solve.failed', { message: e.message }));
    }
  }, 0);
}

function showFit(report) {
  updateCounts();
  writeFindings(report, { dated: !state.geometry.fixedEpoch });
  status('');
}

/** The figures of whichever sky is being read, and the key the overlay caches them under. */
function figuresOf() {
  const culture = getCulture();
  return {
    groups: culture === 'song' ? state.xingguan.xingguan : state.western.constellations,
    groupKey: culture,
  };
}

/**
 * Follow a change of sky culture through everything showing a name or figure. Ranking, residuals
 * and search index do not depend on it.
 */
function applyCulture() {
  const culture = getCulture();
  state.finder.culture = culture;
  state.finder.locale = I18n.getLocale();
  const { groups, groupKey } = figuresOf();
  state.overlay.setGroups(groups, groupKey);
  const lines = culture === 'song' ? 'layer.xingguan' : 'layer.constellations';
  $('lines').dataset.i18nAria = lines;
  $('lines').setAttribute('aria-label', t(lines));
  $('lines').parentElement.dataset.i18nTip = lines;
  $('lines').parentElement.dataset.tip = t(lines);
  refreshTable();
  state.overlay.changed();
}

function refreshTable() {
  state.table.setCentred(state.centred);
  state.table.setRows(pointRows(state.doc.gcps, state.report, (hip) => state.finder.label(hip)));
  state.table.setSelected(state.selectedId);
}

function updateCounts() {
  const total = state.doc.gcps.length;
  const on = state.doc.enabled.length;
  const ready = on >= SOLVE_AT;
  $('solve').setAttribute('aria-disabled', String(!ready));
  const current = Boolean(state.report) && state.answered === pointsStamp();
  $('solve').classList.toggle('is-next', ready && !current);
  $('points-solve').hidden = !ready || current;
  $('solve').dataset.tip = t(ready ? 'studio.solve' : 'studio.solve.too_few');
  $('count').textContent = on ? String(on) : '';
  const marks = state.doc.marks.length;
  const outliers = outliersOf(state.report);
  writeRows($('tally'), tallyRows(state.doc.gcps, marks));
  $('outliers').hidden = !outliers || !current;
  $('outliers-count').textContent = String(outliers);
  $('points-match').hidden = marks < MATCH_AT;
  $('points-export').disabled = !total && !marks;
  $('points-discard').hidden = !total && !marks;
  $('points-restore').hidden = !state.doc.discarded;
}

/** Take every point off the chart, and with them the answer that was worked out from them. */
function discardPoints() {
  state.selectedId = null;
  state.report = null;
  state.rule.setReport(null);
  for (const id of ['epoch-solved', 'epoch-interval', 'chirality', 'law', 'geometry-note']) $(id).textContent = '';
  status('');
  state.doc.clear();
  $('points-restore').focus();
}

/** Bring back what was discarded, and its solve where one was kept. */
async function restorePoints() {
  state.doc.undo();
  $('points-discard').focus();
  const kept = await readFit(state.entry.id, stampNow());
  if (kept) applyReport(kept);
}

// Fewer marks than this leave too little evidence to suggest matching.
const SUGGEST_MATCH_AT = 12;

// The fewest marks a match can be worked out from.
const MATCH_AT = 4;

function nudgeMatch() {
  if (state.doc.marks.length !== SUGGEST_MATCH_AT || state.matched) return;
  status(t('studio.match.nudge'), { transient: true });
}

/**
 * Name every mark at once from their positions on the chart, reading the placement off the
 * marks. Deferred by a timer like the solve.
 */
function matchTheMarks() {
  const marks = state.doc.marks;
  if (marks.length < MATCH_AT) {
    status(t('studio.match.too_few'));
    return;
  }
  status(t('studio.match.working'));
  setTimeout(() => {
    try {
      // Match only stars the reader has plotted.
      const index = planeIndex(state.catalog, state.plane, state.viewEpoch, {
        magLimit: state.stars.magLimit,
        footprint: state.entry?.footprint,
      });
      const report = matchMarks(marks, index, {
        sRange: scaleRange(state.seed.s),
        toleranceDeg: toleranceFor(index),
        bands: magnitudeBands(),
      });
      state.matched = true;
      applyMatch(report);
    } catch (e) {
      console.error(e);
      status(t('studio.match.failed', { message: e.message }));
    }
  }, 0);
}

function applyMatch(report) {
  // How many placements as good would come by chance, and what the other handedness named.
  console.info('[match]', report);
  if (!report.inliers) {
    status(t('studio.match.none'));
    return;
  }

  // Never write in a match that a meaningless placement could have produced.
  if (!report.decisive) {
    status(t('studio.match.refused'));
    return;
  }
  const took = state.doc.adoptMatches(report.pairs);
  setParams({ ...state.params, ...report.placement }, false);
  if (report.placement.chirality !== state.params.chirality) {
    state.doc.setSettings({ chirality: report.placement.chirality });
    refreshComparison();
  }
  status(t('studio.match.took', { marks: report.marks, inliers: took }));
}

// ---- Saving ----

function showMode() {
  const key = state.server.writable ? 'studio.save.disk' : 'studio.save.download';
  $('save').dataset.i18nAria = $('save').dataset.i18nTip = key;
  $('save').dataset.tip = t(key);
  $('save').setAttribute('aria-label', t(key));
}

async function save() {
  const payload = state.doc.toJSON();
  if (!state.server.writable) {
    download(fileFor('gcps'), payload);
    status(t('studio.save.exported'), { transient: true });
    return;
  }
  try {
    await writeToDisk(fileFor('gcps'), payload);
    state.doc.dirty = false;
    await clearSnapshots(state.entry.id);
    status(t('studio.save.written', { n: payload.count }), { transient: true });
  } catch (e) {
    status(t('studio.save.failed', { message: e.message }));
  }
}

// ---- Keys ----

function onKey(ev) {
  // The target can be document or window, which have no matches().
  if (ev.target instanceof Element && ev.target.matches('input, textarea, select')) return;

  // A widget that handled the key has the last word.
  if (ev.defaultPrevented) return;

  if (state.picker.open) {
    if (ev.key >= '1' && ev.key <= '9') {
      ev.preventDefault();
      state.picker.pickAt(Number(ev.key) - 1);
      return;
    }
    if (ev.key === '0') {
      ev.preventDefault();
      state.picker.mark();
      return;
    }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      state.picker.pickCurrent();
      return;
    }
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closePicker();
      return;
    }
    if (ev.key === '/') {
      ev.preventDefault();
      state.picker.focusSearch();
      return;
    }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      state.picker.move(ev.key === 'ArrowDown' ? 1 : -1);
      return;
    }
  }

  const meta = ev.ctrlKey || ev.metaKey;
  if (meta && ev.key.toLowerCase() === 'z') {
    ev.preventDefault();
    if (ev.shiftKey) state.doc.redo();
    else state.doc.undo();
    return;
  }
  if (meta && ev.key.toLowerCase() === 's') {
    ev.preventDefault();
    save();
    return;
  }
  if (meta) return;

  if (state.align.armed && ev.key.startsWith('Arrow')) {
    ev.preventDefault();
    const dx = (ev.key === 'ArrowRight') - (ev.key === 'ArrowLeft');
    const dy = (ev.key === 'ArrowDown') - (ev.key === 'ArrowUp');
    state.align.nudge(dx, dy, ev.shiftKey);
    return;
  }

  switch (ev.key) {
    case 'Tab':
      if (ev.target === state.map.getTargetElement() && step(ev.shiftKey ? -1 : 1)) ev.preventDefault();
      break;
    case 'Delete':
    case 'Backspace':
      if (state.selectedId) {
        ev.preventDefault();
        state.doc.remove(state.selectedId);
        state.selectedId = null;
      }
      break;
    case 'e':
      if (state.selectedId) state.doc.toggle(state.selectedId);
      break;
    case 's':
      solve();
      break;
    case 'a':
      armAlign(!state.align.armed);
      break;
    case ' ':
      // Hold to blink the predicted sky off. A focused button keeps the key so it can be pressed.
      if (ev.target instanceof Element && ev.target.closest('button, a, summary, [role="slider"]')) return;
      ev.preventDefault();
      state.compare.hold(true);
      break;
    default:
      break;
  }
}

addEventListener('keyup', (ev) => {
  if (ev.key === ' ') state.compare?.hold(false);
});

/** The predicted sky is two layers, so the one control has to reach both. */
function setSkyOpacity(alpha) {
  state.skyOpacity = alpha;
  state.stars.setOpacity(alpha);
  state.overlay.setSkyAlpha(alpha);
}

/** The exaggeration the arrows on screen are actually drawn at, which is not the slider. */
function showExaggeration() {
  const scale = residualScale(
    state.overlay.exaggeration,
    state.map.getView().getResolution(),
    state.overlay.taperReference
  );
  $('exaggeration-out').textContent = residualScaleLabel(scale);
}

main().catch((e) => {
  console.error(e);
  status(t('studio.boot.failed', { message: e.message }));
});
