/** chart-source.js - one chart, however it arrived: a tiled IIIF service or a single image. */

import { IIIFSource, IIIFInfo, ImageLayer, ImageStatic, TileLayer } from '../vendor/js/cc-vendor.js';
import { pick } from './i18n.js';
import { createChartProjection } from './projections.js';

// The Kyoto University archive serves the rubbing as a level 2 Image API 3 service with CORS.
// Keep the base pinned: info.json reports the identifier double-encoded (%252F), and tile URLs
// must not be built from that.
export const KYOTO_BASE = 'https://rmda.kulib.kyoto-u.ac.jp/iiif/3/RB00033991%2FRB00033991_00001_0.ptif';

// Tile edge of a synthesised pyramid, so a single image gets the same view configuration.
const TILE = 256;

// Zoom past 1:1 so a control point can be placed on a dot a few pixels wide.
const MIN_RESOLUTION = 0.25;

// ---- Loading ----

/**
 * @typedef {Object} Chart
 * @property {string} id
 * @property {string} kind either 'iiif' or 'image'
 * @property {Object} layer the OpenLayers layer, in the chart's own pixel projection
 * @property {Object} source
 * @property {Object} projection
 * @property {number[]} size image pixels
 * @property {number[]} extent map coordinates
 * @property {number[]} resolutions
 * @property {function(number, number): number[]} imageToMap
 * @property {function(number, number): number[]} mapToImage
 */

/**
 * Load whichever kind of chart an entry describes. Both kinds yield one shape.
 *
 * @param {{id: string, kind: string, service?: string, url?: string, size?: number[],
 *          sheet?: number[], attribution?: string}} entry `sheet` is honoured on a tiled service
 * @returns {Promise<Chart>}
 */
export async function loadChart(entry) {
  if (entry.kind === 'image') return loadImageChart(entry);
  if (entry.kind === 'iiif') return loadIiifChart(entry);
  throw new Error('unknown chart kind: ' + entry.kind);
}

/**
 * A IIIF region is whole pixels, so a fractional scale factor (e-rara has them) gets every tile a
 * silent 400. Keep the advertised ladder only if whole, else use powers of two, which level 2
 * (regionByPx, sizeByW) cuts on demand.
 */
function answerableLadder(options) {
  const advertised = options.resolutions || [];
  if (advertised.length && advertised.every((r) => Number.isInteger(r))) return advertised;
  const tile = (options.tileSize && options.tileSize[0]) || TILE;
  const span = Math.max(options.size[0], options.size[1]);
  const ladder = [1];

  // Coarse enough that the whole plate fits one tile, which is what the opening view needs.
  while (span / ladder[0] > tile) ladder.unshift(ladder[0] * 2);
  return ladder;
}

/** A tiled IIIF Image API service. */
export async function loadIiifChart(entry) {
  const base = entry.service || KYOTO_BASE;
  const resp = await fetch(base + '/info.json');
  if (!resp.ok) throw new Error('IIIF info.json request failed: ' + resp.status);
  const info = await resp.json();

  const options = new IIIFInfo(info).getTileSourceOptions();
  if (!options || options.version === undefined) {
    throw new Error('the service did not describe a usable IIIF image');
  }
  options.resolutions = answerableLadder(options);
  options.url = base;

  // As the OpenLayers IIIF example: take the coarser level between two, never one not served.
  options.zDirection = -1;
  options.crossOrigin = 'anonymous';

  const [width, height] = options.size;
  const projection = createChartProjection(width, height);
  options.projection = projection;

  const source = entry.sheet ? new SheetSource(options, entry.sheet) : new IIIFSource(options);
  const layer = new TileLayer({ source, className: layerClass(entry) });
  const grid = source.getTileGrid();

  return chartRecord(entry, {
    layer,
    source,
    projection,
    size: [width, height],
    extent: grid.getExtent(),
    resolutions: grid.getResolutions(),
  });
}

/**
 * The part of one tile its sheet covers, as left, top, width and height in the tile's pixels.
 *
 * @param {number[]} sheet left, top, right and bottom in image pixels
 * @param {number[]} extent the tile's, in map coordinates
 * @param {number} resolution image pixels to one of the tile's
 */
export function sheetOnTile([left, top, right, bottom], extent, resolution) {
  return [
    (left - extent[0]) / resolution,
    (top + extent[3]) / resolution,
    (right - left) / resolution,
    (bottom - top) / resolution,
  ];
}

/**
 * A photographed sheet cut from its surroundings before warping, since on a sky canvas no outline
 * can enclose an edge running round the pole or over the cut. Its own canvas keeps whole tiles.
 */
export class SheetSource extends IIIFSource {
  constructor(options, sheet) {
    super(options);
    this.cut = new IIIFSource(options);
    this.cut.setTileLoadFunction((tile, src) => loadCut(tile, src, this.cut.getTileGrid(), sheet));
  }

  getTile(z, x, y, pixelRatio, projection, tileCache) {
    const isWarped = projection && projection !== this.getProjection();
    if (isWarped) return this.cut.getTile(z, x, y, pixelRatio, projection, tileCache);
    return super.getTile(z, x, y, pixelRatio, projection, tileCache);
  }
}

// OpenLayers' own number for a tile that failed to load.
const TILE_ERROR = 3;

function loadCut(tile, src, grid, sheet) {
  const coord = tile.getTileCoord();
  const box = sheetOnTile(sheet, grid.getTileCoordExtent(coord), grid.getResolution(coord[0]));
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.onerror = () => tile.setState(TILE_ERROR);
  image.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.beginPath();
    ctx.rect(...box);
    ctx.clip();
    ctx.drawImage(image, 0, 0);
    tile.setImage(canvas);
  };
  image.src = src;
}

/**
 * A chart that is one image. The size fixes the projection extent, so it is probed first unless the
 * entry states it.
 */
export async function loadImageChart(entry) {
  if (entry.size) askAhead(entry.url);
  const [width, height] = entry.size || (await probeImageSize(entry.url));
  const projection = createChartProjection(width, height);
  const extent = [0, -height, width, 0];

  const source = new ImageStatic({
    url: entry.url,
    imageExtent: extent,
    projection,
    // Set crossOrigin only for a server: it makes a blob: URL fail to load.
    crossOrigin: entry.url.startsWith('blob:') ? undefined : 'anonymous',
  });
  const layer = new ImageLayer({ source, className: layerClass(entry) });

  return chartRecord(entry, {
    layer,
    source,
    projection,
    size: [width, height],
    extent,
    resolutions: pyramidFor(width, height),
  });
}

/**
 * Request an image before the map draws. Use the layer's own request mode so the two join.
 */
function askAhead(url) {
  if (url.startsWith('blob:') || typeof Image === 'undefined') return;
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
}

// ---- Shared shape ----

/**
 * Who holds or made a chart, one name an item, in the reader's language. The licence stays in the
 * site's attribution list.
 *
 * @returns {string[]}
 */
export function holdersOf({ attribution }) {
  return ((typeof attribution === 'object' ? pick(attribution) : attribution) || '').split(' · ').filter(Boolean);
}

/** The layer canvas's class, which picks its filter: 'cc-rubbing' only for a row declaring it. */
function layerClass(entry) {
  return entry.filter === 'rubbing' ? 'cc-rubbing' : 'cc-chart';
}

function chartRecord(entry, parts) {
  return {
    id: entry.id,
    kind: entry.kind,
    title: entry.title,
    ...parts,
    // The one place the sign lives: map [x, y] equals image pixel [x, -y].
    imageToMap: (px, py) => [px, -py],
    mapToImage: (x, y) => [x, -y],
  };
}

/** The resolutions a tiled service of this size would offer, for one view setup. */
export function pyramidFor(width, height, minResolution = MIN_RESOLUTION) {
  const top = Math.pow(2, Math.ceil(Math.log2(Math.max(1, Math.max(width, height) / TILE))));
  const out = [];
  for (let r = top; r >= minResolution; r /= 2) out.push(r);
  return out;
}

function probeImageSize(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve([img.naturalWidth, img.naturalHeight]);
    img.onerror = () => reject(new Error('the image could not be loaded: ' + url));
    if (!url.startsWith('blob:')) img.crossOrigin = 'anonymous';
    img.src = url;
  });
}
