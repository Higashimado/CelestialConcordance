/** planes.js - the candidate planes a chart could have been drawn on, scored side by side. */

import { DEFAULT_LAW, SKY_LAWS, paramsFor } from '../projections.js';
import { compareWarps, geoPlaneFor } from './warp.js';

// The ratio a plane must win by before it is named: over a small sheet the laws agree to second
// order.
export const DECISIVE = 1.5;

// ---- Candidates ----

/**
 * Every law, parameterised from the row's projection or footprint (paramsFor). Never fit the
 * parameters to the points that score them: the score becomes circular.
 */
export function candidatePlanes(entry, footprint) {
  const declared = entry?.projection?.law || DEFAULT_LAW;
  return Object.keys(SKY_LAWS).map((law) => {
    const { params, measured } = paramsFor(law, entry, footprint);
    return { law, projection: { law, ...params }, measured, declared: law === declared };
  });
}

/**
 * One candidate, scored out of sample. Ranked on the Helmert: a polynomial or spline absorbs most
 * of the difference between two laws, so the best of the family cannot separate them.
 */
export function scorePlane(candidate, gcps, catalog, o) {
  const row = { law: candidate.law, measured: candidate.measured, declared: candidate.declared, available: false };
  let plane;
  try {
    plane = geoPlaneFor({ ...o.entry, projection: candidate.projection });
  } catch (err) {
    row.reason = err.message;
    return row;
  }
  const cmp = compareWarps(gcps, catalog, { epoch: o.epoch, plane, chirality: o.chirality, distort: false });
  const scored = cmp.rows.filter((r) => r.available && Number.isFinite(r.loo?.rmsArcmin));
  if (!scored.length) {
    row.reason = 'no transformation fitted this set';
    return row;
  }
  const helmert = scored.find((r) => r.type === 'helmert');
  const best = scored.reduce((a, b) => (b.loo.rmsArcmin < a.loo.rmsArcmin ? b : a));
  row.available = true;
  row.rigidArcmin = helmert ? helmert.loo.rmsArcmin : null;
  row.bestArcmin = best.loo.rmsArcmin;
  row.bestType = best.type;
  row.rank = helmert ? helmert.loo.rmsArcmin : best.loo.rmsArcmin;
  return row;
}

// ---- Verdict ----

/**
 * Report both ratios, over the runner-up and over the declared plane: the declared plane can be
 * clearly beaten while the winner is undecided.
 */
export function rankPlanes(rows) {
  const usable = rows.filter((r) => r.available && Number.isFinite(r.rank)).sort((a, b) => a.rank - b.rank);
  const first = usable[0] || null;
  const second = usable[1] || null;
  const declared = usable.find((r) => r.declared) || null;
  const out = { rows: usable, first, second, declared };

  // Those the best is not clear of, itself among them.
  out.leading = usable.filter((r) => r === first || r.rank / first.rank < DECISIVE);
  out.ratio = second ? second.rank / first.rank : null;
  out.overDeclared = declared && first && declared !== first ? declared.rank / first.rank : 1;
  if (!second) out.verdict = 'too-few';
  else if (out.ratio < DECISIVE) out.verdict = 'indistinguishable';
  else out.verdict = 'decided';
  return out;
}

/** Every candidate scored in one call, for a caller that does not need to yield between them. */
export function comparePlanes(gcps, catalog, o) {
  const all = candidatePlanes(o.entry, o.footprint).map((c) => scorePlane(c, gcps, catalog, o));
  return { all, ...rankPlanes(all) };
}
