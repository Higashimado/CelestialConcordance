/** app.js - boot: fetch the data, build the map, wire the controls. */

import { Map as OLMap, defaultControls } from '../vendor/js/cc-vendor.js';
import * as I18n from './i18n.js';
import { cultureAsked, initCulture, getCulture, subscribe as onCulture } from './sky-culture.js';
import { loadChart } from './chart-source.js';
import { loadLibrary, defaultEntry, chartEntry } from './chart-library.js';
import { fillChartList, onChartChosen } from './chart-list.js';
import { chartHref, chartRequest, viewYear, entryForAddress } from './chart-request.js';
import { wireModes } from './page-modes.js';
import { goTo, keepAddress, placeOf, readPlace, whereabouts } from './permalink.js';
import { wireLangSelect } from './lang-select.js';
import { readSeed, normaliseSeed } from './chart-seed.js';
import { ECLIPTIC, toFrame } from './sky-frame.js';
import { ChartMask, canvasesShowing, lineFloor, outlineFor } from './chart-mask.js';
import { pointerFirstInteractions } from './map-input.js';
import { MapControls, canvasChoices, keepRotation } from './map-controls.js';
import { loadCatalog, skyOfDate } from './star-catalog.js';
import { figureName, skyNames, starName, starNameByHip } from './sky-names.js';
import { StarCanvasLayer } from './star-layer.js';
import { GraticuleCanvasLayer } from './graticule-layer.js';
import { FigureCanvasLayer } from './figure-layer.js';
import { FigureHover } from './figure-hover.js';
import { Compare } from './compare.js';
import { MagnitudeLegend } from './mag-legend.js';
import { attachChartRaster, setRasterCanvas } from './sky-raster.js';
import { skyToPixel, pixelToSky } from './fit/model.js';
import { readPoints, registrationFrom, TRANSFORM_SLUGS } from './registration.js';
import { compareWarps, geoPlaneFor } from './fit/warp.js';
import { createModes, decLimits, isRound, canvasIdFor, presetSkyMode, growthOf, verifyAeqdAgreement } from './modes.js';
import { ANCHORS, onScale, YEAR_MAX, YEAR_MIN, YearRule } from './year-rule.js';
import { YearPlayer } from './year-play.js';
import { dissolve, glideTo, glideUpright } from './passage.js';
import { wireCleanDesk } from './clean-desk.js';
import { showCanvas, showPhoto, wireDrop } from './desk.js';
import { layInstruments } from './instruments.js';
import { TableLayer } from './table-layer.js';
import { cycleMark, layerMark } from './marks.js';
import { writeCartouche, writeColophon, writeRows } from './colophon.js';

// Imported for its side effect: it binds the page's one tooltip to [data-gloss] and [data-tip].
import './glossary-tip.js';

// Life and fade of a passing message. NOTICE_FADE_MS MUST be at least --dur-slow.
const NOTICE_MS = 4000;
const FADE_MS = 400;

const state = {
  mode: 'chart',
  // The sky canvas the canvas button goes to; set at boot from the projection the library names.
  skyMode: 'aeqd',
  year: YEAR_MAX,
  // The chart request from the address, handed on to the workbench as it was made.
  request: null,
  // The catalogue row in force, and the id of the row this site is about.
  entry: null,
  subjectId: null,
  opacity: 1,
  // Whether the photograph's surroundings, the silk mounting and the rulers, are shown.
  mount: false,
  // Whether it is shown in its own colours, or as lines.
  photo: false,
  params: null,
  // The fit through the chart's control points, if any, and whether the sky is laid by it.
  registration: null,
  // The control points as their file gives them, and their solve, made when a leaf first opens.
  points: null,
  solution: null,
  aligned: true,
  // Opening parameters, engraved circles and reach of the chart, before any solve.
  geometry: null,
  catalog: null,
  // The sky culture's star names, by HIP. Absent until this page loads them.
  names: null,
  chart: null,
  map: null,
  stars: null,
  modes: null,
};

// Live handle on the application, for checking it from the console.
window.cc = state;

const status = document.getElementById('map-status');
let statusTimer = null;

function setStatus(key, params) {
  say(key ? I18n.t(key, params) : '');
}

/** Put a line on the map, and take it off again when it only reports that something went well. */
function say(text, { transient = false } = {}) {
  clearTimeout(statusTimer);
  status.classList.remove('is-fading');
  status.textContent = text;
  if (!transient) return;
  statusTimer = setTimeout(() => {
    status.classList.add('is-fading');
    statusTimer = setTimeout(() => say(''), FADE_MS);
  }, NOTICE_MS);
}

// ---- Boot ----

// Asked for before anything else, and waited for by whatever has something to say.
const words = I18n.init(I18n.detectLocale());

async function main() {
  // The row the address asks for, in the grammar the workbench reads. Start every fetch it leads
  // to before awaiting the dictionary: a remote image library is the longest wait.
  const library = await loadLibrary();
  const { entry, refusal } = resolveEntry(library, chartRequest());
  state.entry = entry;
  const plate = loadChart(entry).catch((error) => ({ error }));
  const [measuring, clicking] = [readSeed(entry), readPoints(entry)];

  await words;
  I18n.applyDOM();

  // A refusal message has to outlast the load.
  setStatus(...(refusal ?? ['status.loading']));
  showCanvas(state.mode, entry);

  // Draw what needs only the row and the page size while the rest loads.
  writeCartouche(entry);
  const table = new TableLayer();
  table.spread(document.getElementById('map'));

  // Read before anything draws, because the row names the default.
  const place = readPlace();
  initCulture(entry.culture, place.sky);

  // The first library row is the chart this site is about, matching defaultEntry.
  state.subjectId = defaultEntry(library).id;
  const [catalog, sky, western, lodges, measured, points] = await Promise.all([
    loadCatalog(),
    // Star names and asterisms, fetched with the library so the culture switch never waits.
    fetch('data/sky/xingguan.song.json').then((r) => r.json()),
    fetch('data/sky/constellations.iau.json').then((r) => r.json()),
    fetch('data/sky/lodges.song.json').then((r) => r.json()),
    measuring,
    clicking,
  ]);

  // A year in the address wins; otherwise open on the year the chart was drawn for, if known.
  const drawnFor = entry.epoch ?? measured?.params?.epoch;
  state.drawnFor = drawnFor;

  state.catalog = catalog;
  state.xingguan = sky;
  state.western = western;
  state.lodges = lodges.lodges;
  state.names = skyNames(catalog, sky, western);
  state.skyOf = skyOfDate(catalog);

  const plane = geoPlaneFor(entry);
  const lay = (size) => {
    state.geometry = normaliseSeed(measured, size, entry);
    state.params = { ...state.geometry.params };
    if (!points) return;
    state.points = pointsOf(points);

    // Keep the year on the scale.
    const epoch = onScale(drawnFor ?? points.epoch ?? state.params.epoch);
    state.registration = registrationFrom(points.gcps, { catalog, plane, params: state.params, epoch });
  };

  // A row that states its image size is laid at once; a pasted address has to wait for it.
  if (entry.size) lay(entry.size);
  const chart = await plate;
  if (chart.error) {
    console.error('[chart]', chart.error);
    setStatus('status.error', { message: chart.error.message });
    return;
  }
  if (chart.size.join() !== entry.size?.join()) lay(chart.size);
  state.chart = chart;
  if (!refusal) say('');

  // A seed file or a pixel placement is a reading of this plate.
  state.placed = state.geometry.placement.pixels || !!measured;
  state.openingYear = drawnFor ?? state.registration?.epoch ?? YEAR_MAX;
  state.year = onScale(viewYear() ?? state.openingYear);

  // Before the map is framed: the frame leaves room for the title.
  buildColophon();

  // The two polar implementations must agree, or stars and rubbing land apart.
  const drift = verifyAeqdAgreement();
  if (drift > 1) console.warn('[projection] proj4 and the closed form disagree by', drift.toFixed(3), 'm');

  state.modes = createModes(chart, { current: () => state.params, toPixel: skyToImage }, state.geometry, entry);
  state.skyMode = presetSkyMode(entry);
  if (canvasesNow().has(place.canvas)) {
    state.mode = state.skyMode = place.canvas;
    showCanvas(state.mode);
  }

  // With chart pixels registered as a projection, OpenLayers warps one tile layer onto any canvas.
  attachChartRaster(
    { forward: skyToImage, inverse: imageToSky },
    [state.params.cx, -state.params.cy],
    Object.values(state.modes).filter((m) => m.warpsChart)
  );
  setRasterCanvas(state.modes[state.skyMode]);

  const mode = state.modes[state.mode];
  const growth = () => growthOf(state.map.getView());
  state.stars = new StarCanvasLayer({
    catalog,
    sky: state.skyOf,
    project: mode.project,
    wrapX: mode.wrapX,
    mono: false,
    year: state.year,
    growth,
  });

  state.figures = new FigureCanvasLayer({
    catalog,
    sky: state.skyOf,
    project: mode.project,
    ...figuresOf(),
    lodges: state.lodges,
    edges: western.edges,
    decFloor: figureFloor(mode),
    year: state.year,
    growth,
  });

  // Below the stars: the grid is the ground the sky is drawn on.
  state.graticule = new GraticuleCanvasLayer({
    project: mode.place,
    decFloor: floorFor(mode),
    year: state.year,
    frame: state.params.frame,
  });
  state.graticule.setVisible(mode.id !== 'chart');

  state.map = new OLMap({
    target: 'map',
    layers: [chart.layer, state.graticule, state.figures, state.stars],
    view: mode.makeView(),
    // Own rotate control: OpenLayers' hides while the rotation is zero.
    controls: defaultControls({
      attribution: false,
      rotate: false,
      zoomOptions: { target: document.getElementById('view-tools') },
    }),
    interactions: pointerFirstInteractions(),
  });

  frame(mode);
  goTo(state.map.getView(), state.mode, place);
  state.map.on('change:size', () => state.modes[state.mode].holdZoom?.(state.map));

  // Clip the chart to its own outline: the model would otherwise lay opaque blank stone over the
  // southern sky.
  state.mask = new ChartMask(state.chart.layer);
  applyMask(mode);

  state.legend = new MagnitudeLegend(document.getElementById('legend-slot'), {
    mono: state.stars.mono,
    title: I18n.t('legend.mag'),
  });
  const sizeLegend = () => state.legend.setZoom(state.map.getView().getZoom() ?? 3, growth());
  sizeLegend();

  // Listen on the map, because each canvas brings its own view.
  state.map.on('postrender', sizeLegend);

  state.openingLayers = new Set(LAYER_TOGGLES.filter(isOn).map((item) => item.id));
  applyLayers(place.layers);
  buildLayerList();
  buildReadout();
  buildMapControls();
  onRotate();
  wireOpacity();
  wireMagnitude();
  wireModes({ page: 'viewer', request: state.request, year: () => state.year, place: linkedPlace });
  wireLangSelect();
  wireChartPicker(library);
  wireCleanDesk(document.getElementById('desk'), document.getElementById('desk-exit'));

  const anchors = anchorsFor(drawnFor);
  const rule = new YearRule(document.getElementById('year-rule'), {
    year: state.year,
    anchors,
    onChange: (year) => {
      state.player.stop();
      setYear(year);
    },
  });
  state.rule = rule;
  state.player = new YearPlayer({
    dates: anchors.length ? anchors.map((a) => a.year) : [YEAR_MIN],
    end: YEAR_MAX,
    read: () => state.year,
    write: (year) => {
      rule.setYear(year);
      setYear(year);
    },
    onStop: (year) => {
      const anchor = anchors.find((a) => a.year === year);
      say([year, anchor && I18n.t(anchor.key)].filter(Boolean).join(' '), { transient: true });
    },
    onState: (on) => {
      showPlaying(on);
      touchAddress();
    },
  });
  document.getElementById('year-play').addEventListener('click', () => state.player.toggle());
  clearOfLabel(state.year);
  showPlaying(false);

  onCulture(() => {
    const { groups, groupKey } = figuresOf();
    state.figures.setGroups(groups, groupKey);

    // Rebuilt because the figure row is named after the culture.
    buildLayerList();
    buildReadout();
    showPoints();
  });
  I18n.subscribe(() => {
    buildLayerList();
    buildReadout();

    // The plate's title is translated too.
    buildColophon();
    showPlaying(state.player.playing);
    showPoints();
    state.controls.remove();
    buildMapControls();
    state.legend.setTitle(I18n.t('legend.mag'));
  });

  // Wrapped: the listener gets a map event, and buildReadout takes extra rows there.
  state.map.on('moveend', () => buildReadout(state.picked));

  // From here on the address says what is on the map. Every layer is a box that is ticked.
  state.map.on('moveend', touchAddress);
  onCulture(touchAddress);
  document.addEventListener('change', touchAddress);

  const field = document.getElementById('field');
  state.compare = new Compare({ map: state.map, host: field, bar: document.getElementById('compare-marks') });
  state.hover = new FigureHover({
    map: state.map,
    host: field,
    stars: state.stars,
    figures: state.figures,
    catalog,
    shownAt: (x, y) => state.compare.shownAt(x, y),
    onPick: (pick) => {
      state.picked = pick && rowsFor(pick);
      buildReadout(state.picked);
    },
  });

  countPoints();
  state.map.on('postrender', markPoint);

  const readPlate = (x, y) => pixelToSky(x, -y, state.params, plane);
  Object.assign(
    state,
    layInstruments({
      map: state.map,
      table,
      library,
      entry,
      chart,
      catalog,
      mode: () => state.modes[state.mode],
      mount: () => state.mount,
      params: () => state.params,
      toSky: () => state.modes[state.mode].skyAt ?? readPlate,
      apex: () => {
        if (state.mode === 'chart') return isRound(canvasIdFor(plane.law)) ? [state.params.cx, -state.params.cy] : null;
        return isRound(state.mode) ? [0, 0] : null;
      },
      known: () => state.mode !== 'chart' || state.placed,
      lodges: state.lodges,
      sky: state.skyOf,
      year: () => state.year,
      onOpen: openChart,
      onLeaf,
    })
  );
}

// ---- Where The Sky Falls ----

const laidByPoints = () => (state.aligned ? state.registration : null);

/** Of-date sky to image pixels, by the control points when there are any. */
function skyToImage(ra, dec) {
  const by = laidByPoints();
  if (by) return state.year === by.epoch ? by.forward(ra, dec) : by.passing(ra, dec);
  return skyToPixel(ra, dec, state.params, geoPlaneFor(state.entry));
}

/** The way back, by the same road, which is how a sky canvas draws the chart. */
function imageToSky(x, y) {
  const by = laidByPoints();
  return by ? by.inverse(x, y) : pixelToSky(x, y, state.params, geoPlaneFor(state.entry));
}

function setAligned(on) {
  state.aligned = on;
  const mode = state.modes[state.mode];
  state.stars.setProject(mode.project, { wrapX: mode.wrapX });
  state.figures.changed();

  // The sky canvases cached tiles warped through the old registration.
  if (state.mode !== 'chart') state.chart.source.refresh();
  buildReadout(state.picked);
  showPoints();
}

// ---- The Points And Their Solve ----

/** A file's points, with the placement and year they were put down against. */
function pointsOf({ gcps, epoch, chirality, placement }) {
  const rows = gcps.map((g, i) => ({ ...g, id: g.id ?? `p${i + 1}`, enabled: g.enabled !== false }));
  return { gcps: rows, epoch, chirality, placement };
}

/** A chart without points has neither leaf, and one with them says how many there are. */
function countPoints() {
  const { points } = state;
  for (const tab of document.querySelectorAll("#spine :is([data-leaf='points'], [data-leaf='solve'])"))
    tab.hidden = !points;
  document.getElementById('count').textContent = points ? points.gcps.filter((g) => g.enabled).length : '';
}

/** Fill a leaf when it is first opened. Nothing it needs is fetched before that. */
async function onLeaf(name) {
  if (name !== 'points') choosePoint(null);
  if (!state.points || (name !== 'points' && name !== 'solve') || state.solution) return;
  state.solution = { working: true };
  const [table, solution] = await Promise.all([import('./point-table.js'), import('./solution.js')]);
  Object.assign(state.solution, solution, {
    table: new table.PointTable(document.getElementById('table'), {
      onSelect: choosePoint,
      onHover: (id) => {
        state.solution.pointed = pointBy(id);
        markPoint();
      },
    }),
  });
  showPoints();
  setStatus('studio.solve.working');

  // A solve takes seconds, so let the line paint first. Use a timer: frame callbacks stop in a
  // hidden tab.
  setTimeout(() => {
    try {
      solvePoints();
      say('');
    } catch (e) {
      console.error(e);
      setStatus('studio.solve.failed', { message: e.message });
    }
    showPoints();
  }, 30);
}

/** The same solve the workbench makes of the same file, so that both pages give one answer. */
function solvePoints() {
  const { catalog, entry, geometry, points, solution } = state;
  const { gcps } = points;
  if (gcps.filter((g) => g.enabled).length < solution.SOLVE_AT) return;
  const plane = geoPlaneFor(entry);
  const { gaitu, centred } = solution.capabilitiesOf(entry, plane);

  // A placement made against another year's sky is no start.
  const placement = entry.epoch && points.epoch !== entry.epoch ? null : points.placement;
  const epoch = entry.epoch ?? points.epoch ?? geometry.params.epoch;
  const chirality = points.chirality ?? geometry.params.chirality;
  const from = { ...geometry.params, epoch, chirality, ...placement };
  const report = solution.solveChart({ gcps, catalog, params: from, geometry, plane, gaitu, centred, epoch });
  const { params } = report;
  const year = report.epoch.estimate;
  const comparison = compareWarps(gcps, catalog, { epoch: year, chirality: params.chirality, plane });
  if (gaitu) comparison.model = solution.modelRow(gcps, { catalog, plane, params, report, epoch: year });
  Object.assign(solution, { report, comparison, plane, centred });
}

/** Write both leaves in the language and the sky in force. */
function showPoints() {
  const { solution, points, geometry } = state;
  if (!solution?.table) return;
  const { report, comparison, plane, centred, table } = solution;
  const outliers = solution.outliersOf(report);
  writeRows(document.getElementById('tally'), [
    ...solution.tallyRows(points.gcps, 0),
    ...(outliers ? [[I18n.t('studio.chip.outliers'), String(outliers), I18n.gloss('outliers')]] : []),
  ]);
  table.setCentred(centred ?? true);
  const label = (hip) => starNameByHip(state.names, hip, getCulture(), I18n.getLocale());
  table.setRows(solution.pointRows(points.gcps, report, label));

  const drawn = laidByPoints()?.type ?? 'gaitu';
  solution.writeComparison(document.getElementById('transforms'), comparison ?? null, drawn);
  if (!report) return;
  solution.writeFindings(report, { dated: !geometry.fixedEpoch });
  const row = [comparison.model, ...comparison.rows].find((r) => r?.type === drawn && r.available);
  solution.writeDistortion(row);
  const params = { ...report.params, epoch: report.epoch.estimate };
  if (row) solution.writeSkyResidual(row, { points: centred && comparison.points, params, plane });
}

const pointBy = (id) => state.points?.gcps.find((g) => g.id === id) ?? null;

/** Bring a point to the middle of the map and keep it ringed. */
function choosePoint(id) {
  if (!state.solution?.table) return;
  state.solution.chosen = pointBy(id);
  if (!id) state.solution.pointed = null;
  state.solution.table.setSelected(id);
  const center = state.solution.chosen && onCanvas(state.solution.chosen);
  if (center) glideTo(state.map.getView(), center);
  markPoint();
}

/** Where a point lies on the canvas in force, or null when that canvas does not reach it. */
function onCanvas({ resource: [x, y] }) {
  if (state.mode === 'chart') return [x, -y];
  const sky = imageToSky(x, y);
  return sky && state.modes[state.mode].project(sky[0], sky[1]);
}

/** Ring the point under the pointer in the table, or the one that was pressed. */
function markPoint() {
  const mark = document.getElementById('point-mark');
  const point = state.solution?.pointed ?? state.solution?.chosen;
  const at = point && onCanvas(point);
  const pixel = at && state.map.getPixelFromCoordinate(at);
  mark.hidden = !pixel;
  if (pixel) mark.style.translate = `${pixel[0]}px ${pixel[1]}px`;
}

// ---- Year ----

function setYear(year) {
  state.year = year;
  touchAddress();
  state.stars.setYear(year);
  clearOfLabel(year);

  // The grid is of date and needs only the ecliptic's obliquity for the year.
  state.graticule.setYear(year);
  state.figures.setYear(year);
  buildReadout();
}

/** The dates worth marking: the stone's own four, or the one year another chart states. */
function anchorsFor(drawnFor) {
  if (state.entry.id === state.subjectId) return ANCHORS;
  return drawnFor === undefined ? [] : [{ year: drawnFor, key: 'anchor.chart' }];
}

const PLAY_ICONS = {
  play: '<path d="M4 2.5 13 8 4 13.5Z"/>',
  stop: '<path d="M4 4h8v8H4Z"/>',
};

/** On a phone the button shares the year label's row and moves to the other end when it nears. */
function clearOfLabel(year) {
  document.getElementById('year-play').classList.toggle('is-far', year < 400);
}

function showPlaying(on) {
  const button = document.getElementById('year-play');
  button.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" fill="currentColor">${PLAY_ICONS[on ? 'stop' : 'play']}</svg>`;
  button.dataset.tip = I18n.t(on ? 'year.stop' : 'year.play');
  button.setAttribute('aria-label', button.dataset.tip);
}

// ---- The Address ----

/** Open a canvas on its picture, and note where that left the map. */
function frame(mode) {
  if (mode.frame) mode.frame(state.map);
  state.framed = whereabouts(state.map.getView(), state.mode);
}

/** What the other page can show as well: where the map stands, and whose sky is on it. */
function linkedPlace() {
  return { ...placeOf(state.map.getView(), state.mode, state.framed), sky: cultureAsked(state.entry.culture) };
}

const touchAddress = keepAddress(() => {
  // A year that is running is not one anybody chose.
  const year = state.player?.playing || state.year === state.openingYear ? undefined : state.year;
  const layers = LAYER_TOGGLES.filter((item) => isOn(item) !== state.openingLayers.has(item.id))
    .map((item) => (isOn(item) ? '' : '-') + item.id)
    .join(',');
  return chartHref(state.request, { year, place: { ...linkedPlace(), layers } });
});

// ---- Choosing a chart ----

function wireChartPicker(library) {
  const panel = document.getElementById('chart-picker');
  const list = document.getElementById('chart-library');
  const fill = () => fillChartList(list, library, state.entry);
  fill();
  wireDrop(document.getElementById('chart-pick'), panel, () => state.journal?.open(null));
  onChartChosen(list, openChart);
  I18n.subscribe(fill);
}

function openChart(id) {
  location.search = chartHref({ kind: 'library', id });
}

// ---- Mode switching ----

function buildMapControls() {
  state.controls = new MapControls(document.getElementById('view-tools'), {
    chart: { id: 'chart', label: I18n.t('mode.chart') },
    sky: canvasChoices(state.modes),
    mode: state.mode,
    onMode: (id) => dissolve(() => setMode(id)),
    showing: canvasesNow,
    uprightLabel: I18n.t('map.north'),
    onUpright: () => glideUpright(state.map.getView()),
  });
  state.map.getView().on('change:rotation', onRotate);
}

// The one rotation handler; keepRotation re-attaches it on every canvas change.
function onRotate() {
  state.controls.setRotation(state.map.getView().getRotation());
}

/** The sky canvases the chart comes up on as it is laid now. */
function canvasesNow() {
  const { entry, chart, modes, geometry, year } = state;
  return canvasesShowing({ entry, chart, modes, geometry, epoch: year, toSky: imageToSky });
}

function setMode(id) {
  if (id === state.mode || !state.modes[id]) return;
  state.mode = id;
  const mode = state.modes[id];
  showCanvas(id);

  state.controls.setMode(id);

  // Tile zoom is measured on the showing canvas, whose scale per degree differs widely.
  setRasterCanvas(mode);

  // One layer serves all canvases: OpenLayers warps its chart-pixel tiles by the boot transforms.
  keepRotation(state.map, mode.makeView, onRotate);
  frame(mode);
  applyMask(mode);
  state.stars.setProject(mode.project, { wrapX: mode.wrapX });
  state.graticule.setProject(mode.place, floorFor(mode), isRound(mode.id));
  state.figures.setProject(mode.project);
  state.figures.setDecFloor(figureFloor(mode));

  // The stone has its own engraved circles and names, which a modern grid would compete with.
  state.graticule.setVisible(mode.id !== 'chart' && state.graticuleWanted !== false);
  document.getElementById('overlay-block').hidden = !mode.warpsChart;
  buildLayerList();
  buildReadout();
}

// ---- Layers ----

// A row with a drawing folds out of the rail, the two plate rows are one button's steps, and the
// rest are listed in the journal.
const LAYER_TOGGLES = [
  {
    id: 'stars',
    label: 'layer.stars',
    get: () => state.stars.getVisible(),
    set: (v) => state.stars.setVisible(v),
  },
  {
    id: 'mono',
    label: 'layer.mono',
    tip: 'tip.mono',
    get: () => state.stars.mono,
    set: showMono,
  },
  {
    id: 'graticule',
    label: 'layer.graticule',
    sky: true,
    wanted: () => state.graticuleWanted !== false,
    get: () => state.graticule.getVisible(),
    set: (v) => {
      state.graticuleWanted = v;
      state.graticule.setVisible(v && state.mode !== 'chart');
    },
  },
  {
    id: 'ecliptic',
    label: 'layer.ecliptic',
    sky: true,
    get: () => state.graticule.ecliptic,
    set: (v) => state.graticule.setEcliptic(v),
  },
  {
    id: 'figures',
    icon: 'figures',
    label: () => (getCulture() === 'song' ? 'layer.xingguan' : 'layer.constellations'),
    get: () => state.figures.lines,
    set: (v) => state.figures.setLines(v),
  },
  {
    id: 'bounds',
    label: 'layer.bounds',
    gloss: 'iau-bounds',
    get: () => state.figures.showBounds,
    set: (v) => state.figures.setBounds(v),
  },
  {
    id: 'lodges',
    icon: 'lodges',
    label: 'layer.lodges',
    get: () => state.figures.showLodges,
    set: (v) => state.figures.setLodges(v),
  },
  {
    id: 'rubbing',
    plate: true,
    get: () => state.chart.layer.getVisible(),
    set: (v) => state.chart.layer.setVisible(v),
  },
  {
    id: 'photo',
    plate: true,
    get: () => state.photo,
    set: (v) => {
      state.photo = v;
      showPhoto(v);
      applyMask(state.modes[state.mode]);
      state.chart.layer.changed();
      state.map.render();
    },
  },
  {
    id: 'aligned',
    label: 'layer.aligned',
    tip: 'tip.aligned',
    on: () => !!state.registration,
    get: () => state.aligned,
    set: setAligned,
  },
  {
    id: 'mount',
    label: 'layer.mount',
    tip: 'tip.mount',
    // What a sheet has round it in the photograph, or a round chart in the corners of its paper.
    on: () => state.mode === 'chart' && !!(state.entry.sheet || discMiddle()),
    get: () => state.mount,
    set: (v) => {
      state.mount = v;
      applyMask(state.modes[state.mode]);
      state.chart.layer.changed();
    },
  },
];

/** Whether a layer is asked for, which may differ from whether it shows on this canvas. */
const isOn = (item) => (item.wanted ?? item.get)();

/** Put layers on and out as an address asks, before the list of them is built. */
function applyLayers(asked) {
  for (const item of LAYER_TOGGLES) {
    if (asked.includes(item.id)) item.set(true);
    else if (asked.includes('-' + item.id)) item.set(false);
  }
}

/** The plate as lines on the page, as it was photographed, or out of sight. */
function plateMark() {
  const [plate, photo] = ['rubbing', 'photo'].map((id) => LAYER_TOGGLES.find((item) => item.id === id));
  const shown = photo.get() ? 'photo' : 'lines';
  return cycleMark({
    id: 'toggle-plate',
    label: I18n.t('layer.rubbing'),
    steps: [
      { id: 'lines', icon: 'rubbing', label: I18n.t('layer.plate.lines') },
      { id: 'photo', icon: 'photo', label: I18n.t('layer.photo') },
      { id: 'off', icon: 'rubbing', label: I18n.t('layer.plate.off') },
    ],
    step: plate.get() ? shown : 'off',
    set: (step) => {
      dissolve(() => {
        plate.set(step !== 'off');
        photo.set(step === 'photo');
        touchAddress();
      });
    },
  });
}

function showMono(on) {
  state.stars.setMono(on);
  state.legend.setMono(on);
}

/** The middle of the disc a round chart draws, in map coordinates, while it is shown as lines. */
function discMiddle() {
  const { entry, params, placed, photo } = state;
  return placed && !photo && isRound(canvasIdFor(geoPlaneFor(entry).law)) ? [params.cx, -params.cy] : null;
}

function applyMask(mode) {
  const { entry, chart, geometry, mount } = state;
  state.mask.set(outlineFor({ entry, chart, mode, geometry, mount, middle: discMiddle() }));
}

/** How far south this canvas reaches, which is where the grid has to stop. */
function floorFor(mode) {
  return decLimits(mode)[0];
}

/**
 * How far south a drawn line may go. Stars draw anywhere, but on the chart's own canvas generated
 * lines must stop at the chart's reach, the same figure the mask is cut to.
 */
function figureFloor(mode) {
  return Math.max(floorFor(mode), lineFloor(state.entry, state.geometry));
}

/** The figures of whichever sky is being read, and the key the layer caches them under. */
function figuresOf() {
  const culture = getCulture();
  return {
    groups: culture === 'song' ? state.xingguan.xingguan : state.western.constellations,
    groupKey: culture,
  };
}

function buildLayerList() {
  const ul = document.getElementById('layer-list');
  ul.replaceChildren();
  const menu = document.getElementById('sky-marks');
  for (const mark of menu.querySelectorAll('label.mark')) mark.remove();
  document.getElementById('toggle-plate')?.remove();
  document.getElementById('layer-marks').append(plateMark());
  for (const item of LAYER_TOGGLES) {
    if (item.plate) continue;
    const label = I18n.t(typeof item.label === 'function' ? item.label() : item.label);
    if (item.icon) {
      const set = (on) => dissolve(() => item.set(on));
      menu.append(layerMark({ id: 'toggle-' + item.id, icon: item.icon, label, on: item.get(), set }));
      continue;
    }

    // Omit rows this canvas cannot carry.
    if (item.sky && state.mode === 'chart') continue;
    if (item.on && !item.on()) continue;
    const li = document.createElement('li');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = 'toggle-' + item.id;
    input.checked = item.get();
    input.addEventListener('change', () => dissolve(() => item.set(input.checked)));

    // Nest the box in its label so the whole row is the hit target.
    const row = document.createElement('label');
    row.className = 'toggle';
    if (item.tip) row.dataset.tip = I18n.t(item.tip);
    if (item.gloss) row.dataset.gloss = I18n.gloss(item.gloss);
    row.append(input, document.createTextNode(' ' + label));
    li.append(row);
    ul.appendChild(li);
  }
}

/** Who the plate belongs to, and what it is, taken from the row it was opened from. */
function buildColophon() {
  const { entry } = state;
  writeColophon(entry, entry.id === state.subjectId, state.geometry.placement);
  writeCartouche(entry);
}

/** By what the modern sky is laid on the chart, and how far out it is where no point holds it. */
function laidRows() {
  const by = laidByPoints();
  const how = I18n.gloss('laid');
  if (!by && !state.placed) return [[I18n.t('laid'), I18n.t('laid.guess'), how]];
  if (!by) return [[I18n.t('laid'), I18n.t('laid.chart'), how, I18n.gloss('laid-chart')]];
  const slug = TRANSFORM_SLUGS[by.type];
  return [[I18n.t('laid'), I18n.t('transform.' + slug), how, I18n.gloss('transform-' + slug)]];
}

/** What the page has nowhere else: the year and the canvas each stand in their place. */
function buildReadout(extra) {
  writeRows(document.getElementById('readout'), [...laidRows(), ...(Array.isArray(extra) ? extra : [])]);
}

/** What the pointer or the reticle has met, as rows of the readout. */
function rowsFor({ star, group }) {
  const rows = [];
  if (group) {
    const kind = getCulture() === 'song' ? 'xingguan' : 'constellation';
    rows.push([I18n.t('readout.' + kind), figureName(group, I18n.getLocale()), I18n.gloss(kind)]);
  }
  if (star === null) return rows;
  rows.push([
    starName(state.names, star, getCulture(), I18n.getLocale()) || I18n.t('layer.stars'),
    state.catalog.mag[star].toFixed(2) + ' mag',
  ]);
  return [...rows, ...positionRows(state.stars.positionOf(star))];
}

/**
 * A star's position in the coordinates the chart is graduated in: ecliptic longitude and latitude
 * on a chart drawn about the ecliptic pole.
 */
function positionRows(sky) {
  if (state.params.frame !== ECLIPTIC) {
    return [
      [I18n.t('readout.ra'), sky.ra.toFixed(3) + '°', I18n.gloss('ra')],
      [I18n.t('readout.dec'), sky.dec.toFixed(3) + '°', I18n.gloss('dec')],
    ];
  }
  const [lon, lat] = toFrame(sky.ra, sky.dec, state.year, ECLIPTIC);
  return [
    [I18n.t('readout.lon'), lon.toFixed(3) + '°', I18n.gloss('lon')],
    [I18n.t('readout.lat'), lat.toFixed(3) + '°', I18n.gloss('lat')],
  ];
}

// ---- Magnitude limit ----

function wireMagnitude() {
  const input = document.getElementById('maglimit');
  const out = document.getElementById('maglimit-out');
  const paint = () => {
    const mag = Number(input.value) / 10;
    state.stars.setMagLimit(mag);
    out.textContent = mag.toFixed(1);
    let n = 0;
    for (let i = 0; i < state.catalog.n; i++) {
      if (state.catalog.mag[i] <= mag) n++;
    }
    document.getElementById('maglimit-note').textContent = I18n.t('stars.count', { n });
  };
  input.value = String(Math.round(state.stars.magLimit * 10));
  input.addEventListener('input', paint);
  I18n.subscribe(paint);
  paint();
}

// ---- Overlay opacity ----

function wireOpacity() {
  const input = document.getElementById('opacity');
  const out = document.getElementById('opacity-out');
  input.addEventListener('input', () => {
    state.opacity = Number(input.value) / 100;
    out.textContent = input.value + '%';
    state.chart.layer.setOpacity(state.opacity);
  });
  document.getElementById('overlay-block').hidden = !state.modes[state.mode].warpsChart;
}

/**
 * The row the address asks for, or the default with a word about why. A local file is parked in
 * the workbench's storage and cannot be opened here.
 *
 * @returns {{entry: Object, refusal: (Array|undefined)}} the row, and the message when it is not
 *          the one asked for
 */
function resolveEntry(library, request) {
  state.request = request;
  let refusal;
  if (request.kind === 'library') {
    const hit = chartEntry(library, request.id);
    if (hit) return { entry: hit };
    refusal = ['status.no_chart', { id: request.id }];
  } else if (request.kind === 'address') {
    return { entry: entryForAddress(request.url, request.mode) };
  } else if (request.kind === 'local') {
    refusal = ['status.no_local'];
  }
  state.request = { kind: 'default' };
  return { entry: defaultEntry(library), refusal };
}

main().catch(async (e) => {
  console.error(e);
  await words;
  setStatus('status.error', { message: e.message });
});
