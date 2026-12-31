/** instruments.js - lay out what both pages carry: readings, globe, zoom and journal. */

import { discIn, insideOutline } from './chart-mask.js';
import { neatRoom, wireDrop, wireJournal } from './desk.js';
import { Globe } from './globe.js';
import { azimuthOf, Graduation, graduationOf } from './graduation.js';
import { getLocale, isHan, subscribe as onLocale, t } from './i18n.js';
import { hanName } from './sky-names.js';
import { wireCultureMark } from './marks.js';
import { layPhone } from './phone.js';
import { getCulture, subscribe as onCulture } from './sky-culture.js';
import { EQUATORIAL } from './sky-frame.js';
import { skyOutline } from './table-layer.js';

// Readings along each edge of the map, for its outline on the globe.
const OUTLINE = 12;

// Thirty degrees from one pole and from the other. The hours of a round chart are pointed out by
// whichever of the two it shows.
const SPOKE_LATS = [60, -60];

/**
 * @param {Object} o
 * @param {Object} o.map
 * @param {Object} o.library the catalogue
 * @param {Object} o.entry the chart in hand
 * @param {Object} o.chart its image, from chart-source
 * @param {function(): import('./modes.js').Mode} o.mode the canvas on show
 * @param {function(): boolean} o.mount whether the photograph's surroundings are shown
 * @param {Object} o.catalog the stars
 * @param {function(): Object} o.params the chart's geometry in force
 * @param {function(): (function(number, number): (number[]|null))} o.toSky how the canvas on
 *        show reads a map coordinate, as right ascension and declination
 * @param {function(): (number[]|null)} o.apex where that canvas's straight meridians meet
 * @param {function(): boolean} o.known whether that reading rests on a measurement; no degrees
 *        are written round the chart while it is a guess
 * @param {Object[]} o.lodges the lunar lodges, each named with the star it begins at
 * @param {function(number): Float64Array} o.sky the catalogue at a year, shared with the layers
 * @param {function(): number} o.year the year the sky is drawn for
 * @param {function(string): void} o.onOpen given the id of a chart chosen on the globe
 * @param {function(string|null): void} [o.onLeaf] told which leaf of the journal is open
 * @returns {{graduation: Graduation, globe: Globe, journal: Object}}
 */
export function layInstruments(o) {
  const el = (id) => document.getElementById(id);
  const { frame, chirality } = o.params();

  const equatorial = (frame ?? EQUATORIAL) === EQUATORIAL;

  // What is being read: its edge, and the disc on it when its meridians meet in one point.
  const sheet = () => {
    const mode = o.mode();
    const chart = mode.id === 'chart';
    const outline = chart ? sheetCorners(o.chart, o.mount() ? null : o.entry.sheet) : skyOutline(mode);
    const apex = o.known() ? o.apex() : null;
    const disc =
      apex &&
      (chart
        ? discIn(sheetCorners(o.chart, o.entry.sheet), apex)
        : { at: apex, radius: Math.max(...outline.map(([x, y]) => Math.hypot(x - apex[0], y - apex[1]))) });
    return { outline, disc, kind: chart ? 'chart' : 'sky', spokes: disc ? spokesOf(mode) : null };
  };

  const reader = () => {
    if (!o.known()) return () => null;
    const { outline, disc, spokes } = sheet();
    const inside = disc
      ? ([x, y]) => Math.hypot(x - disc.at[0], y - disc.at[1]) < disc.radius
      : (at) => insideOutline(outline, at);
    const read = graduationOf({ toSky: o.toSky(), inside, frame, year: o.year() });
    if (!spokes) return read;
    const azimuth = azimuthOf(disc.at, spokes);
    return (at) => read(at) ?? [azimuth(at), null];
  };

  // What a chart that is no disc covers of the page, in pixels, while the view is not turned.
  const paper = () => {
    const { outline, disc } = sheet();
    if (disc || Math.abs(o.map.getView().getRotation()) > 1e-3) return null;
    const corners = outline.map((at) => o.map.getPixelFromCoordinate(at));
    if (!corners.every(Boolean)) return null;
    const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };

  const dial = () => {
    const { disc, spokes } = sheet();
    const toPixel = (at) => o.map.getPixelFromCoordinate(at);
    const at = spokes && toPixel(disc.at);
    if (!at) return null;
    const towards = (k) => {
      const [x, y] = toPixel(spokes[k]);
      return [x - at[0], y - at[1]];
    };
    const [zx, zy] = towards(0);
    const [qx, qy] = towards(6);
    return {
      at,
      radius: disc.radius / o.map.getView().getResolution(),
      zero: Math.atan2(zy, zx),
      turn: Math.sign(zx * qy - zy * qx),
      lodges: equatorial && getCulture() === 'song' ? lodgesAt(o) : null,
    };
  };

  const { table } = o;
  table.sheet = sheet;
  o.map.getLayers().insertAt(0, table);
  const graduation = new Graduation({ map: o.map, host: el('field'), reader, dial, paper, hours: equatorial });
  onCulture(() => graduation.draw());
  onLocale(() => graduation.draw());

  // A canvas keeps whatever face it was drawn in, so a font that arrives late is drawn again.
  document.fonts?.addEventListener('loadingdone', () => {
    graduation.draw();
    table.changed();
  });

  const globe = new Globe(el('globe'), {
    charts: o.library.charts,
    current: o.entry,
    chirality,
    catalog: o.catalog,
    onOpen: o.onOpen,
  });
  const follow = () => globe.follow(...windowOf(o.map, o.toSky()));
  o.map.on('moveend', follow);
  follow();

  const labelZoom = () => {
    for (const [name, key] of [
      ['.ol-zoom-in', 'map.zoom_in'],
      ['.ol-zoom-out', 'map.zoom_out'],
    ]) {
      const button = el('view-marks').querySelector(name);
      button.removeAttribute('title');
      button.dataset.tip = t(key);
      button.setAttribute('aria-label', t(key));
    }
  };
  labelZoom();
  onLocale(labelZoom);

  wireCultureMark(el('culture-mark'));
  wireDrop(el('sky-fold'), el('sky-marks'));
  const journal = wireJournal(el('spine'), el('journal'), o.onLeaf);
  layPhone(journal);
  return { graduation, globe, journal };
}

/** Where each of the twenty-four hours runs to from the middle of a round canvas, or null. */
function spokesOf(mode) {
  for (const lat of SPOKE_LATS) {
    const ends = Array.from({ length: 24 }, (_, hour) => mode.place(15 * hour, lat));
    if (ends.every((end) => end && end.every(Number.isFinite))) return ends;
  }
  return null;
}

/** The lodges' names and where each begins, in right ascension of the year on show. */
function lodgesAt({ lodges, catalog, sky, year }) {
  const positions = sky(year());
  const locale = getLocale();
  return lodges
    .map(({ hip, name }) => ({
      row: catalog.byHip.get(hip),
      name: isHan(locale) ? hanName(name, locale) : name.pinyin,
    }))
    .filter(({ row }) => row !== undefined)
    .map(({ row, name }) => ({ lon: positions[2 * row], name }));
}

/** The corners of the paper in the photograph, or of the whole photograph. */
function sheetCorners(chart, sheet) {
  const [left, top, right, bottom] = sheet ?? [0, 0, ...chart.size];
  return [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ].map(([x, y]) => chart.imageToMap(x, y));
}

/** What the map holds: the sky at its middle, and along the inside of its border. */
function windowOf(map, toSky) {
  const size = map.getSize();
  if (!size) return [null, []];
  const at = (x, y) => {
    const coordinate = map.getCoordinateFromPixel([x, y]);
    const sky = coordinate && toSky(coordinate[0], coordinate[1]);
    return sky && Number.isFinite(sky[0]) && Math.abs(sky[1]) <= 90 ? sky : null;
  };
  const room = neatRoom(size[0]);
  const [x0, y0, x1, y1] = [room, room, size[0] - room, size[1] - room];
  const corners = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  const outline = corners.flatMap(([ax, ay], k) => {
    const [bx, by] = corners[(k + 1) % 4];
    return Array.from({ length: OUTLINE }, (_, i) =>
      at(ax + ((bx - ax) * i) / OUTLINE, ay + ((by - ay) * i) / OUTLINE)
    );
  });
  return [at(size[0] / 2, size[1] / 2), outline];
}
