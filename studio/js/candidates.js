/** candidates.js - which catalogue star the operator probably meant by that click. */

import { skyOfDate } from '../../js/star-catalog.js';
import { skyNames, starNameByHip } from '../../js/sky-names.js';

// A click among crowded dots is ambiguous, so answer with a short ranked list showing distance
// and magnitude.

// The number keys that pick them stop at nine.
const MAX_CANDIDATES = 9;
const MAX_MATCHES = 9;

// Ordered lexicographically: bright stars near the click first, then middling, then faint; never
// a weighted sum. Fainter bands reach less far. reachDeg is on the sky, so it holds on any chart.
const BANDS = [
  { name: 'bright', magnitude: 3.5, reachDeg: 8.8 },
  { name: 'middle', magnitude: 5.0, reachDeg: 6.1 },
  { name: 'faint', magnitude: Infinity, reachDeg: 3.4 },
];

// Image pixels to the degree, when nobody has said. The Suzhou stone's own scale.
const ASSUMED_PX_PER_DEGREE = 46.2;

/** The magnitude cutoffs, brightest band first; the blind match reads them too. */
export function magnitudeBands() {
  return BANDS.filter((b) => Number.isFinite(b.magnitude)).map((b) => b.magnitude);
}

/** The widest any band looks, which is what a caller has to gather within. */
export function clickRadiusPx(pxPerDegree = ASSUMED_PX_PER_DEGREE) {
  return Math.max(...BANDS.map((b) => b.reachDeg)) * pxPerDegree;
}

// The dot product of unit vectors gives separations that stay sound near the pole.
function unitVector(raDeg, decDeg) {
  const ra = (raDeg * Math.PI) / 180;
  const dec = (decDeg * Math.PI) / 180;
  const cos = Math.cos(dec);
  return [cos * Math.cos(ra), cos * Math.sin(ra), Math.sin(dec)];
}

function bandOf(mag) {
  const m = Number.isFinite(mag) ? mag : Infinity;
  return BANDS.findIndex((b) => m <= b.magnitude);
}

export class CandidateFinder {
  /**
   * @param {import('../../js/star-catalog.js').StarCatalog} catalog
   * @param {Object} [xingguan] the parsed xingguan.song.json, which carries both the
   *        traditional name of each star and the asterism it belongs to.
   * @param {function(number): Float64Array} [sky] the catalogue at a year, shared
   * @param {Object} [western] the parsed constellations.iau.json, which names the constellations
   */
  constructor(catalog, xingguan, sky, western) {
    this.catalog = catalog;
    this.names = skyNames(catalog, xingguan, western);

    // Shared with the layers that draw, so one epoch costs one pass over the catalogue.
    this.skyOf = sky || skyOfDate(catalog);
    this.pxPerDegree = ASSUMED_PX_PER_DEGREE;
    this.sky = null;
    this.pixels = null;
    this.epoch = null;
    this.index = null;
    this.groupOf = new Map();
    this.starNames = xingguan?.starNames || {};

    // The culture names are shown in. Search indexes every name: Betelgeuse finds 参宿四 (Betelgeuse).
    this.culture = 'song';
    this.locale = 'zh-Hans';
    for (const group of xingguan?.xingguan || []) {
      for (const hip of group.stars) {
        if (!this.groupOf.has(hip)) this.groupOf.set(hip, group.name);
      }
    }
  }

  /** The display name of any star, whether or not it is a candidate right now. */
  label(hip) {
    return starNameByHip(this.names, hip, this.culture, this.locale);
  }

  /**
   * Reproject the whole catalogue through the transformation that is drawing.
   *
   * @param {number} epoch
   * @param {function(number, number): (number[]|null)} skyToImage
   * @param {number} [pxPerDegree] the chart's scale, turning each band's reach into image pixels
   */
  refresh(epoch, skyToImage, pxPerDegree) {
    if (Number.isFinite(pxPerDegree) && pxPerDegree > 0) this.pxPerDegree = pxPerDegree;
    const n = this.catalog.n;
    if (this.epoch !== epoch) {
      this.sky = this.skyOf(epoch);
      this.epoch = epoch;
    }
    if (!this.pixels || this.pixels.length !== 2 * n) this.pixels = new Float64Array(2 * n);
    for (let i = 0; i < n; i++) {
      const q = skyToImage(this.sky[2 * i], this.sky[2 * i + 1]);
      this.pixels[2 * i] = q ? q[0] : NaN;
      this.pixels[2 * i + 1] = q ? q[1] : NaN;
    }
  }

  /**
   * The stars a click might have meant, brightest band first and nearest within each.
   *
   * @param {number[]} imageXY the click, in full resolution image pixels
   * @param {Set<number>} taken Hipparcos numbers already spoken for
   * @param {number} magLimit faintest magnitude the star layer draws; fainter are skipped
   */
  near(imageXY, taken = new Set(), magLimit = Infinity) {
    if (!this.pixels) return [];
    const [cx, cy] = imageXY;
    const found = [];
    for (let i = 0; i < this.catalog.n; i++) {
      const x = this.pixels[2 * i];
      if (x !== x) continue;
      const mag = this.catalog.mag[i];
      if (mag > magLimit) continue;
      const band = bandOf(mag);
      const reach = BANDS[band].reachDeg * this.pxPerDegree;
      const dx = x - cx;
      const dy = this.pixels[2 * i + 1] - cy;
      if (Math.abs(dx) > reach || Math.abs(dy) > reach) continue;
      const distance = Math.hypot(dx, dy);
      if (distance > reach) continue;
      const hip = this.catalog.hip[i];
      if (!hip || taken.has(hip)) continue;
      found.push({
        hip,
        index: i,
        band,
        distancePx: distance,
        mag,
        predicted: [x, this.pixels[2 * i + 1]],
        sky: [this.sky[2 * i], this.sky[2 * i + 1]],
      });
    }
    found.sort((a, b) => a.band - b.band || a.distancePx - b.distancePx);
    return found.slice(0, MAX_CANDIDATES);
  }

  /**
   * The nearest catalogue star by distance alone, for hover: no magnitude prior.
   *
   * @param {number[]} imageXY
   * @param {number} radiusPx
   */
  /**
   * The catalogue star closest to a sky position, to match points from a foreign file.
   *
   * @returns {{hip: number, index: number, arcmin: number}|null}
   */
  nearestInSky(raDeg, decDeg) {
    if (!this.sky) return null;
    const target = unitVector(raDeg, decDeg);
    let best = null;
    for (let i = 0; i < this.catalog.n; i++) {
      const hip = this.catalog.hip[i];
      if (!hip) continue;
      const v = unitVector(this.sky[2 * i], this.sky[2 * i + 1]);
      const dot = target[0] * v[0] + target[1] * v[1] + target[2] * v[2];
      if (!best || dot > best.dot) best = { hip, index: i, dot };
    }
    if (!best) return null;
    const angle = Math.acos(Math.min(1, Math.max(-1, best.dot)));
    return { hip: best.hip, index: best.index, arcmin: (angle * 180 * 60) / Math.PI };
  }

  nearest(imageXY, radiusPx) {
    if (!this.pixels) return null;
    let best = null;
    for (let i = 0; i < this.catalog.n; i++) {
      const x = this.pixels[2 * i];
      if (x !== x) continue;
      const dx = x - imageXY[0];
      if (Math.abs(dx) > radiusPx) continue;
      const dy = this.pixels[2 * i + 1] - imageXY[1];
      if (Math.abs(dy) > radiusPx) continue;
      const d = Math.hypot(dx, dy);
      if (d > radiusPx || (best && d >= best.d)) continue;
      if (!this.catalog.hip[i]) continue;
      best = { d, index: i };
    }
    if (!best) return null;
    const i = best.index;
    return {
      hip: this.catalog.hip[i],
      index: i,
      mag: this.catalog.mag[i],
      predicted: [this.pixels[2 * i], this.pixels[2 * i + 1]],
    };
  }

  /**
   * Search every star by name, variant, toneless pinyin, western name, Bayer letter or HIP number.
   *
   * @param {string} query
   * @param {number[]} [imageXY] the click, so a match can still report how far off it is
   * @param {Set<number>} [taken]
   */
  search(query, imageXY, taken = new Set()) {
    const q = normalise(query);
    if (q.length < 1) return [];
    if (!this.index) this._buildIndex();

    const hits = [];
    for (const entry of this.index) {
      if (taken.has(entry.hip)) continue;
      const at = entry.text.indexOf(q);
      if (at < 0) continue;

      // Prefix matches rank first; magnitude breaks ties.
      const rank = entry.heads.some((h) => h.startsWith(q)) ? 0 : 1;
      hits.push({ entry, rank, mag: this.catalog.mag[entry.index] });
    }
    hits.sort((a, b) => a.rank - b.rank || a.mag - b.mag);
    return hits.slice(0, MAX_MATCHES).map((h) => this._asCandidate(h.entry.index, imageXY));
  }

  /** A catalogue row in the shape the picker renders, whether or not it is near anything. */
  _asCandidate(i, imageXY) {
    const hip = this.catalog.hip[i];
    const x = this.pixels ? this.pixels[2 * i] : NaN;
    const y = this.pixels ? this.pixels[2 * i + 1] : NaN;
    const known = x === x && imageXY;
    return {
      hip,
      index: i,
      distancePx: known ? Math.hypot(x - imageXY[0], y - imageXY[1]) : NaN,
      mag: this.catalog.mag[i],
      predicted: x === x ? [x, y] : null,
      sky: this.sky ? [this.sky[2 * i], this.sky[2 * i + 1]] : null,
    };
  }

  /** Built on the first search: most sessions never search. */
  _buildIndex() {
    this.index = [];
    for (let i = 0; i < this.catalog.n; i++) {
      const hip = this.catalog.hip[i];
      if (!hip) continue;
      const own = this.starNames[hip];
      const group = this.groupOf.get(hip);
      const han = [own, group].flatMap((name) => [name?.zh, name?.['zh-Hant'], name?.ja]);
      const heads = [...han, this.catalog.proper[i], this.catalog.bayer[i]];
      const parts = [
        ...heads,
        ...(own?.also || []),
        ...[own, group].flatMap((name) => [name?.pinyin, name?.en, name?.fr, name?.es, name?.it]),
        `hip${hip}`,
        String(hip),
      ];
      this.index.push({
        hip,
        index: i,
        heads: heads.filter(Boolean).map(normalise),
        text: parts.filter(Boolean).map(normalise).join(' '),
      });
    }
  }
}

/** Case folded, tone marks removed, spaces stripped, so beiji finds Běi Jí (北极). */
function normalise(s) {
  return String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s'·.-]/g, '');
}
