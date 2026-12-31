/** groups.js - a fit's residuals gathered by the figure each star belongs to. */

import { bootstrapQuantiles, rms } from './resample.js';

// Fewer points than this and a row reports its count and no statistic. A convention: the same
// floor below which the solve refuses.
const MINIMUM = 4;

// ---- Membership ----

/**
 * Which figures each catalogue star belongs to, by HIP number. Members are `stars`, else the line
 * vertices. A star in two figures (lodges and enclosures overlap) is entered under both.
 *
 * @param {{id: string, stars?: number[], lines?: number[][]}[]} groups
 * @returns {Map<number, string[]>}
 */
export function membership(groups) {
  const byHip = new Map();
  for (const group of groups) {
    const hips = group.stars?.length ? group.stars : (group.lines || []).flat();
    for (const hip of new Set(hips)) {
      const owners = byHip.get(hip);
      if (owners) owners.push(group.id);
      else byHip.set(hip, [group.id]);
    }
  }
  return byHip;
}

// ---- Residuals by figure ----

/**
 * One row per figure with the residuals of its control points. Use the whole-chart fit's residuals:
 * refitting per figure absorbs the local error. The caller picks the figures, so one set can be
 * laid over several charts. Rows below the minimum report `n` and nulls.
 *
 * @param {Object[]} points each with hip and arcmin, or radialArcmin and tangentialArcmin
 * @param {{id: string, name?: Object, stars?: number[], lines?: number[][]}[]} groups
 * @param {{minimum?: number, samples?: number}} [options]
 * @returns {{rows: Object[], matched: number, unmatched: number[]}}
 */
export function groupResiduals(points, groups, options = {}) {
  const minimum = options.minimum ?? MINIMUM;
  const byHip = membership(groups);
  const named = new Map(groups.map((g) => [g.id, g]));

  const held = new Map();
  const unmatched = [];
  let matched = 0;
  for (const point of points) {
    const owners = byHip.get(point.hip);
    if (!owners) {
      unmatched.push(point.hip);
      continue;
    }
    matched++;
    for (const id of owners) {
      const list = held.get(id) || [];
      list.push(point);
      held.set(id, list);
    }
  }

  const rows = [];
  for (const [id, list] of held) {
    const group = named.get(id);
    const values = list.map(angular);
    const enough = list.length >= minimum;
    rows.push({
      id,
      name: group.name ?? null,
      n: list.length,
      // Points shared with another figure: rows with overlap are not independent samples.
      overlap: list.filter((p) => (byHip.get(p.hip) || []).length > 1).length,
      hips: list.map((p) => p.hip),
      arcmin: enough ? rms(values) : null,
      radialArcmin: enough ? channel(list, 'radialArcmin') : null,
      tangentialArcmin: enough ? channel(list, 'tangentialArcmin') : null,
      interval: enough ? bootstrapQuantiles(values, rms, { samples: options.samples }) : null,
    });
  }

  // Worst first; rows without a statistic follow, largest first.
  rows.sort((a, b) => {
    if (a.arcmin === null && b.arcmin === null) return b.n - a.n;
    if (a.arcmin === null) return 1;
    if (b.arcmin === null) return -1;
    return b.arcmin - a.arcmin;
  });
  return { rows, matched, unmatched };
}

/**
 * One point's error as an angle on the sky: a warp row's `arcmin`, or the quadrature sum of the
 * model's two perpendicular channels.
 */
function angular(point) {
  if (Number.isFinite(point.arcmin)) return point.arcmin;
  const r = point.radialArcmin;
  const t = point.tangentialArcmin;
  if (!Number.isFinite(r) || !Number.isFinite(t)) return NaN;
  return Math.hypot(r, t);
}

/** One channel's root mean square, or null where points lack it, as far from a pole. */
function channel(list, key) {
  const values = list.map((p) => p[key]);
  return values.every((v) => Number.isFinite(v)) ? rms(values) : null;
}
