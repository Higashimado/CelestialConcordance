/** match.js - which catalogue star each mark on a chart is, before anybody has said. */

import { KDBush } from '../../vendor/js/cc-vendor.js';
import { positionsForYear } from '../star-catalog.js';

const RAD = 180 / Math.PI;

// ---- The catalogue in one chart's plane ----

/**
 * A test for whether an of-date sky position falls inside the cap a catalogue row states.
 *
 * The cap bounds the index: other laws throw distant stars to absurd plane places, and each
 * star kept is one a mark can land on by chance.
 */
function capOf(footprint) {
  if (!footprint || !(footprint.radius > 0)) return null;
  const d = 1 / RAD;
  const cosR = Math.cos(footprint.radius * d);
  const decC = footprint.dec * d;
  const raC = footprint.ra * d;
  const cx = Math.cos(decC) * Math.cos(raC);
  const cy = Math.cos(decC) * Math.sin(raC);
  const cz = Math.sin(decC);
  return (raDeg, decDeg) => {
    const dec = decDeg * d;
    const ra = raDeg * d;
    const c = Math.cos(dec);
    return c * Math.cos(ra) * cx + c * Math.sin(ra) * cy + Math.sin(dec) * cz >= cosR;
  };
}

/**
 * The catalogue laid out on one chart's own plane at one year, indexed for radius queries.
 * Use the plane from geoPlaneFor: a conic sheet indexed in a polar plane matches nothing.
 *
 * @param {Object} catalog from js/star-catalog.js
 * @param {Object} plane from geoPlaneFor in js/fit/warp.js
 * @param {number} epoch Julian year
 * @param {Object} [options] magLimit, the faintest star indexed, and footprint, the cap this
 *        chart holds, as a sky centre and a radius in degrees
 * @returns {Object} within, at, hipAt, count, brightest, spread
 */
export function planeIndex(catalog, plane, epoch, options = {}) {
  const magLimit = Number.isFinite(options.magLimit) ? options.magLimit : Infinity;
  const sky = positionsForYear(catalog, epoch);
  const cap = capOf(options.footprint);

  // Two passes: kdbush is sized at construction.
  const keep = [];
  const xy = [];
  for (let i = 0; i < catalog.n; i++) {
    // A star with no Hipparcos number cannot become a control point.
    if (!catalog.hip[i]) continue;
    if (!(catalog.mag[i] <= magLimit)) continue;
    if (cap && !cap(sky[2 * i], sky[2 * i + 1])) continue;
    const q = plane.fromSky(sky[2 * i], sky[2 * i + 1], epoch);
    if (!q || !Number.isFinite(q[0]) || !Number.isFinite(q[1])) continue;
    keep.push(i);
    xy.push(q[0], q[1]);
  }
  if (keep.length < 2) {
    throw new Error(`the magnitude limit ${magLimit} leaves ${keep.length} stars on this plane to match against`);
  }

  const tree = new KDBush(keep.length);
  for (let k = 0; k < keep.length; k++) tree.add(xy[2 * k], xy[2 * k + 1]);
  tree.finish();

  // Catalogue index to slot.
  const slotOf = new Map();
  for (let k = 0; k < keep.length; k++) slotOf.set(keep[k], k);

  // Brightest first: the pair table relies on this order.
  const brightest = keep.slice().sort((a, b) => catalog.mag[a] - catalog.mag[b]);

  return {
    count: keep.length,
    epoch,
    magLimit,
    plane,
    brightest,

    // Catalogue indices within r of a plane point, unordered.
    within(x, y, r) {
      return tree.within(x, y, r).map((slot) => keep[slot]);
    },

    // The plane point of one catalogue index, or null when it does not project.
    at(i) {
      const slot = slotOf.get(i);
      return slot === undefined ? null : [xy[2 * slot], xy[2 * slot + 1]];
    },

    // The magnitude of a catalogue index, the only prior a bare mark has.
    magAt(i) {
      return catalog.mag[i];
    },

    // The Hipparcos number of a catalogue index, which is what a control point carries.
    hipAt(i) {
      return catalog.hip[i];
    },

    // The indexed catalogue index for a Hipparcos number, or -1.
    indexOfHip(hip) {
      const i = catalog.byHip.get(hip);
      return i === undefined || !slotOf.has(i) ? -1 : i;
    },

    // How many other indexed stars sit within r of a typical one.
    density(r, samples = 400) {
      // Sample at the stars, where marks sit. An area count is wrong: the azimuthal plane
      // thins toward the rim, and overstating density in clusters errs on the strict side.
      const step = Math.max(1, Math.floor(keep.length / samples));
      let sum = 0;
      let taken = 0;
      for (let k = 0; k < keep.length; k += step) {
        sum += tree.within(xy[2 * k], xy[2 * k + 1], r).length - 1;
        taken++;
      }
      return taken ? sum / taken : 0;
    },

    // How far the indexed stars reach from the plane's origin, as a radius in degrees.
    spread() {
      let far = 0;
      for (let k = 0; k < keep.length; k++) far = Math.max(far, Math.hypot(xy[2 * k], xy[2 * k + 1]));
      return far;
    },
  };
}

// ---- Two points make a placement ----

/**
 * The placement two correspondences imply, exactly. With A = s cos(phi0), B = s sin(phi0):
 * x = cx + A q0 + B q1, y = cy + chirality (B q0 - A q1).
 * The chirality is a reflection and must be given: the caller tries both.
 *
 * @param {number[]} ma image pixels of the first mark
 * @param {number[]} mb image pixels of the second mark
 * @param {number[]} qa plane point of the star the first mark is taken to be
 * @param {number[]} qb plane point of the star the second mark is taken to be
 * @param {number} chirality +1 globe-view, -1 sky-view
 * @returns {Object|null} a placement, or null when the two plane points coincide
 */
export function similarityFromPair(ma, mb, qa, qb, chirality) {
  const dq0 = qb[0] - qa[0];
  const dq1 = qb[1] - qa[1];
  const den = dq0 * dq0 + dq1 * dq1;
  if (!(den > 0)) return null;
  const dx = mb[0] - ma[0];
  const dy = chirality * (mb[1] - ma[1]);
  const A = (dq0 * dx - dq1 * dy) / den;
  const B = (dq1 * dx + dq0 * dy) / den;
  const s = Math.hypot(A, B);
  if (!(s > 0)) return null;
  return {
    cx: ma[0] - (A * qa[0] + B * qa[1]),
    cy: ma[1] - chirality * (B * qa[0] - A * qa[1]),
    s,
    phi0: (((Math.atan2(B, A) * RAD) % 360) + 360) % 360,
    chirality,
  };
}

// ---- The search ----

// Two marks make a placement; four leave two to vote on it.
const MIN_MARKS = 4;

const DEFAULTS = {
  toleranceDeg: 1,
  // The pair table is quadratic in this. The search needs only one correct pair in it.
  brightest: 100,
  // Cap on mark pairs tried, which also discounts the evidence. Every mark still votes, and
  // markPairs gives each mark a long baseline before any mark gets a second.
  maxPairs: 60,
  chirality: 'both',
  passes: 10,
  // Magnitude cutoffs, brightest band first: a brighter band beats a nearer star, since a
  // reader marks the bright dots. Empty means nearest only; the caller supplies the cutoffs.
  bands: [],
};

/** Which magnitude band a star falls in, brightest first; one past the end when it is faint. */
function bandOf(mag, bands) {
  for (let k = 0; k < bands.length; k++) if (mag <= bands[k]) return k;
  return bands.length;
}

/** Pairs of marks to build placements from: longest baseline first, every mark before any twice. */
function markPairs(marks, maxPairs) {
  const n = marks.length;
  const ranked = marks.map((m, a) => {
    const rank = [];
    for (let b = 0; b < n; b++) {
      if (b === a) continue;
      rank.push({ b, d: Math.hypot(marks[b].resource[0] - m.resource[0], marks[b].resource[1] - m.resource[1]) });
    }
    rank.sort((x, y) => y.d - x.d);
    return rank;
  });
  const seen = new Set();
  const out = [];
  for (let round = 0; round < n && out.length < maxPairs; round++) {
    for (let a = 0; a < n && out.length < maxPairs; a++) {
      const partner = ranked[a][round];
      if (!partner || !(partner.d > 0)) continue;
      const lo = Math.min(a, partner.b);
      const hi = Math.max(a, partner.b);
      const key = lo + ':' + hi;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([lo, hi]);
    }
  }
  return out;
}

/** Every pair among the brightest indexed stars, by plane distance, so a band can be cut. */
function pairTable(index, brightest) {
  const stars = index.brightest.slice(0, brightest);
  const at = stars.map((i) => index.at(i));
  const pairs = [];
  for (let a = 0; a < stars.length; a++) {
    for (let b = a + 1; b < stars.length; b++) {
      pairs.push({ i: stars[a], j: stars[b], d: Math.hypot(at[b][0] - at[a][0], at[b][1] - at[a][1]) });
    }
  }
  pairs.sort((p, q) => p.d - q.d);
  return pairs;
}

/** First index in a distance-sorted table whose distance reaches d. */
function lowerBound(pairs, d) {
  let lo = 0;
  let hi = pairs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pairs[mid].d < d) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Image pixels back to the chart's own plane, under one placement.
 * The linear part [[A, B], [B, -A]] squares to s^2 I, so it inverts itself up to s^2.
 */
function inversePlacement(p) {
  const rad = p.phi0 / RAD;
  const A = p.s * Math.cos(rad);
  const B = p.s * Math.sin(rad);
  const s2 = p.s * p.s;
  return (m) => {
    const u = m[0] - p.cx;
    const v = p.chirality * (m[1] - p.cy);
    return [(A * u + B * v) / s2, (B * u - A * v) / s2];
  };
}

/**
 * Which star each mark falls on under one placement, and how well. A star answers at most one
 * mark, or one bright star counts as several inliers. Returns null once floor is out of reach.
 */
function vote(marks, index, placement, toleranceDeg, floor = 0, bands = []) {
  const toPlane = inversePlacement(placement);
  const used = new Set();
  const pairs = [];
  let sq = 0;
  for (let k = 0; k < marks.length; k++) {
    if (pairs.length + (marks.length - k) < floor) return null;
    const q = toPlane(marks[k].resource);
    let best = -1;
    let bestD = Infinity;
    let bestBand = Infinity;
    for (const i of index.within(q[0], q[1], toleranceDeg)) {
      if (used.has(i)) continue;
      const p = index.at(i);
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      const band = bands.length ? bandOf(index.magAt(i), bands) : 0;
      if (band < bestBand || (band === bestBand && d < bestD)) {
        bestBand = band;
        bestD = d;
        best = i;
      }
    }
    if (best < 0) continue;
    used.add(best);
    pairs.push({ markId: marks[k].id, index: best, hip: index.hipAt(best), residualDeg: bestD });
    sq += bestD * bestD;
  }
  return { pairs, sq, rmsDeg: pairs.length ? Math.sqrt(sq / pairs.length) : Infinity };
}

// Tolerance multiples the refinement walks down: a rough start lies outside the basin of the
// asked tolerance. Only the last rung's reading is returned.
const LADDER = [8, 4, 2, 1];

/** Which mark was read as which star, as one comparable string. */
function signatureOf(pairs) {
  return pairs.map((p) => p.markId + ':' + p.index).join(';');
}

/** The chance of k or more successes in n trials of probability p, summed in logs. */
function binomialTail(n, k, p) {
  if (k <= 0) return 1;
  if (k > n) return 0;
  const q = Math.min(Math.max(p, 1e-12), 1 - 1e-12);
  const logF = new Float64Array(n + 1);
  for (let i = 2; i <= n; i++) logF[i] = logF[i - 1] + Math.log(i);
  const lp = Math.log(q);
  const lq = Math.log1p(-q);
  let sum = 0;
  for (let i = k; i <= n; i++) sum += Math.exp(logF[n] - logF[i] - logF[n - i] + i * lp + (n - i) * lq);
  return Math.min(sum, 1);
}

// Accept an answer only when chance alone would give fewer placements than this.
const DECISIVE_AT = 0.01;

/**
 * How many placements this search would be expected to throw up by chance alone: the
 * binomial tail times the number tried. Two of the marks built the placement and do not vote.
 */
function expectedByChance(budget, marks, inliers, perMark) {
  // Floor the budget at one placement, or an empty scale band reads as near certainty.
  return Math.max(budget, 1) * binomialTail(Math.max(0, marks - 2), Math.max(0, inliers - 2), perMark);
}

/** More inliers wins; the same number of inliers is settled by which sits closer. */
function beats(a, b) {
  if (!a) return false;
  if (!b) return true;
  return a.pairs.length !== b.pairs.length ? a.pairs.length > b.pairs.length : a.sq < b.sq;
}

/**
 * The least squares placement over a set of correspondences, linear in cx, cy, A and B.
 * With w = chirality * y and both sides centred, the normal equations separate.
 */
function similarityFromPairs(pairs, marks, index, chirality) {
  const at = new Map(marks.map((m) => [m.id, m.resource]));
  const rows = [];
  let mx = 0;
  let mw = 0;
  let m0 = 0;
  let m1 = 0;
  for (const p of pairs) {
    const m = at.get(p.markId);
    const q = index.at(p.index);
    if (!m || !q) continue;
    rows.push([m[0], chirality * m[1], q[0], q[1]]);
    mx += m[0];
    mw += chirality * m[1];
    m0 += q[0];
    m1 += q[1];
  }
  if (rows.length < 2) return null;
  mx /= rows.length;
  mw /= rows.length;
  m0 /= rows.length;
  m1 /= rows.length;

  let num0 = 0;
  let num1 = 0;
  let den = 0;
  for (const row of rows) {
    const X = row[0] - mx;
    const W = row[1] - mw;
    const Q0 = row[2] - m0;
    const Q1 = row[3] - m1;
    num0 += Q0 * X - Q1 * W;
    num1 += Q1 * X + Q0 * W;
    den += Q0 * Q0 + Q1 * Q1;
  }
  if (!(den > 0)) return null;
  const A = num0 / den;
  const B = num1 / den;
  const s = Math.hypot(A, B);
  if (!(s > 0)) return null;
  return {
    cx: mx - (A * m0 + B * m1),
    cy: chirality * (mw - (B * m0 - A * m1)),
    s,
    phi0: (((Math.atan2(B, A) * RAD) % 360) + 360) % 360,
    chirality,
  };
}

/**
 * Iterated closest point: re-read every mark under the placement, re-solve on what was read,
 * and stop when the reading stops changing.
 * A step that reads fewer marks is refused, or two readings of a crowded pair can oscillate.
 *
 * @param {Array} marks image points, each with an id and a resource pixel pair
 * @param {Object} index from planeIndex
 * @param {Object} placement the four numbers and the chirality to start from
 * @param {Object} [options] toleranceDeg and passes
 * @returns {{placement: Object, pairs: Array, sq: number, rmsDeg: number, passes: number}}
 */
export function refine(marks, index, placement, options = {}) {
  const o = { ...DEFAULTS, ...options };
  let current = placement;
  let passes = 0;
  let read = vote(marks, index, current, o.toleranceDeg, 0, o.bands);
  for (const rung of LADDER) {
    const reach = o.toleranceDeg * rung;
    read = vote(marks, index, current, reach, 0, o.bands);
    let signature = signatureOf(read.pairs);
    for (let step = 0; step < o.passes; step++) {
      const next = similarityFromPairs(read.pairs, marks, index, current.chirality);
      if (!next) break;
      const stepped = vote(marks, index, next, reach, 0, o.bands);
      if (stepped.pairs.length < read.pairs.length) break;
      const mark = signatureOf(stepped.pairs);
      current = next;
      read = stepped;
      passes++;
      if (mark === signature) break;
      signature = mark;
    }
  }
  return { placement: current, ...vote(marks, index, current, o.toleranceDeg, 0, o.bands), passes };
}

/**
 * Name every mark on a chart nobody has named a star on: pairs of marks against pairs of
 * bright stars in the scale range, both chiralities, all marks voting.
 * Report decisive only against expectedByChance: some placement always wins the vote.
 *
 * @param {Array} marks image points, each with an id and a resource pixel pair
 * @param {Object} index from planeIndex, whose magnitude limit is the set voted over
 * @param {Object} options sRange required; also toleranceDeg, bands and the DEFAULTS keys
 * @returns {Object} placement, pairs, inliers, expectedByChance, decisive, chirality, tried
 */
export function matchMarks(marks, index, options = {}) {
  const o = { ...DEFAULTS, ...options };
  if (!Array.isArray(o.sRange) || !(o.sRange[0] > 0) || !(o.sRange[1] > o.sRange[0])) {
    throw new Error('matchMarks needs an sRange: the scale is the one unknown a pair of points cannot bracket');
  }
  if (marks.length < MIN_MARKS) {
    throw new Error(
      `matchMarks needs ${MIN_MARKS} marks before an answer can be checked, and was given ${marks.length}`
    );
  }
  const sMin = o.sRange[0];
  const sMax = o.sRange[1];
  const table = pairTable(index, o.brightest);
  const chiralities = o.chirality === 'both' ? [1, -1] : [o.chirality];

  // Count the whole budget up front: an early stop must not shrink the discount.
  const pairs = markPairs(marks, o.maxPairs);
  let budget = 0;
  for (const pair of pairs) {
    const dpx = Math.hypot(
      marks[pair[1]].resource[0] - marks[pair[0]].resource[0],
      marks[pair[1]].resource[1] - marks[pair[0]].resource[1]
    );
    budget += 2 * (lowerBound(table, dpx / sMin) - lowerBound(table, dpx / sMax));
  }
  budget *= chiralities.length;
  const perMark = index.density(o.toleranceDeg);

  // The fewest inliers that would be believed; reaching it ends the search.
  let enough = marks.length + 1;
  for (let k = MIN_MARKS; k <= marks.length; k++) {
    if (expectedByChance(budget, marks.length, k, perMark) < DECISIVE_AT) {
      enough = k;
      break;
    }
  }

  const ranking = [];
  let best = null;
  let tried = 0;
  for (const chirality of chiralities) {
    let found = null;
    search: for (const pair of pairs) {
      const ma = marks[pair[0]].resource;
      const mb = marks[pair[1]].resource;
      const dpx = Math.hypot(mb[0] - ma[0], mb[1] - ma[1]);
      const from = lowerBound(table, dpx / sMax);
      const to = lowerBound(table, dpx / sMin);
      for (let k = from; k < to; k++) {
        const i = table[k].i;
        const j = table[k].j;
        for (const order of [
          [i, j],
          [j, i],
        ]) {
          const cand = similarityFromPair(ma, mb, index.at(order[0]), index.at(order[1]), chirality);
          tried++;
          if (!cand || cand.s < sMin || cand.s > sMax) continue;
          const read = vote(marks, index, cand, o.toleranceDeg, found ? found.pairs.length : 0, o.bands);
          if (beats(read, found)) found = { ...read, placement: cand };
          if (found && found.pairs.length >= enough) break search;
        }
      }
    }
    if (!found) continue;
    const settled = refine(marks, index, found.placement, o);
    ranking.push({
      chirality,
      inliers: settled.pairs.length,
      rmsDeg: settled.rmsDeg,
      expectedByChance: expectedByChance(budget, marks.length, settled.pairs.length, perMark),
    });
    if (beats(settled, best)) best = settled;
  }

  ranking.sort((x, y) => x.expectedByChance - y.expectedByChance || y.inliers - x.inliers);
  const inliers = best ? best.pairs.length : 0;
  const chance = expectedByChance(budget, marks.length, inliers, perMark);
  const decisive = inliers >= MIN_MARKS && chance < DECISIVE_AT;
  return {
    placement: best ? best.placement : null,
    pairs: best ? best.pairs : [],
    inliers,
    marks: marks.length,
    rmsDeg: best ? best.rmsDeg : Infinity,
    perMark,
    budget,
    expectedByChance: chance,
    decisive,
    chirality: {
      value: best ? best.placement.chirality : null,
      ranking,
      // Confident only when the other handedness fails the chance test too.
      confident: decisive && ranking.length > 1 && ranking[1].expectedByChance >= DECISIVE_AT,
    },
    epoch: index.epoch,
    toleranceDeg: o.toleranceDeg,
    plane: { frame: index.plane.frame, law: index.plane.law },
    tried,
  };
}

// ---- Does geometry agree with the reader ----

/**
 * Whether the star each control point names is the star its pixel actually falls on.
 * A diagnostic, never a correction. Run it after a solve: points matched at one epoch can
 * stop agreeing when the epoch moves.
 *
 * @param {Array} gcps control points, each with id, hip and a resource pixel pair
 * @param {Object} index from planeIndex
 * @param {Object} placement the four numbers and the chirality the chart is drawn at
 * @param {Object} [options] toleranceDeg, the radius a disagreement is looked for within
 * @returns {Array} one row per point: id, hip, chosenDeg, nearestHip, nearestDeg, agrees
 */
export function auditIdentifications(gcps, index, placement, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const toPlane = inversePlacement(placement);
  const rows = [];
  for (const g of gcps) {
    const q = toPlane(g.resource);
    let nearest = -1;
    let nearestDeg = Infinity;
    let nearestBand = Infinity;
    for (const i of index.within(q[0], q[1], o.toleranceDeg)) {
      const p = index.at(i);
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      const band = o.bands.length ? bandOf(index.magAt(i), o.bands) : 0;
      if (band < nearestBand || (band === nearestBand && d < nearestDeg)) {
        nearestBand = band;
        nearestDeg = d;
        nearest = i;
      }
    }
    const chosen = index.indexOfHip(g.hip);
    const chosenAt = chosen < 0 ? null : index.at(chosen);
    const chosenDeg = chosenAt ? Math.hypot(chosenAt[0] - q[0], chosenAt[1] - q[1]) : null;
    rows.push({
      id: g.id,
      hip: g.hip,
      chosenDeg,
      nearestHip: nearest < 0 ? null : index.hipAt(nearest),
      nearestDeg: nearest < 0 ? null : nearestDeg,
      agrees: nearest >= 0 && index.hipAt(nearest) === g.hip,
    });
  }
  return rows;
}

/**
 * The matching tolerance for this chart: the radius at which a typical star has `crowding`
 * neighbours. Wider, chance readings swamp the vote; tighter, drawing error goes unread.
 *
 * @param {Object} index from planeIndex
 * @param {number} [crowding] neighbours a typical star is allowed inside the radius
 * @returns {number} degrees on the chart's own plane
 */
export function toleranceFor(index, crowding = 0.12) {
  // Bisection: the density is sampled and has no inverse.
  let lo = 0;
  let hi = Math.max(index.spread() / 4, 1);
  for (let step = 0; step < 20; step++) {
    const mid = (lo + hi) / 2;
    if (index.density(mid) > crowding) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}
