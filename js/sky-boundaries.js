/** sky-boundaries.js - the lines dividing the sky: lunar lodges and the IAU boundaries. */

import { precessionMatrixBetween, raDecToVector, vectorToRaDec } from './precession.js';

// A boundary is a curve defined in one frame and drawn in another: sample it along itself before
// moving it.
const SAMPLE_DEG = 2;

// Meridians stop short of the pole, where converging lines would knot.
const POLE_GAP_DEG = 1;

// ---- Lunar Lodges ----

/**
 * The twenty-eight lodge dividers, as meridians through the determinative stars. Do not precess
 * them here: the sky passed in is already of date, where a divider is the star's own meridian.
 *
 * @param {{hip: number, index: number, name: Object}[]} lodges from lodges.song.json
 * @param {import('./star-catalog.js').StarCatalog} catalog
 * @param {Float64Array} sky positions of date, from positionsForYear
 * @param {number} decFloor the southern limit of this canvas
 * @returns {Array<{index: number, ra: number, points: number[][]}>}
 */
export function lodgePaths(lodges, catalog, sky, decFloor) {
  const out = [];
  for (const lodge of lodges) {
    const i = catalog.byHip.get(lodge.hip);

    // A lodge is defined by its determinative star: without it there is no divider.
    if (i === undefined) continue;
    const ra = sky[2 * i];
    const points = [];
    for (let dec = 90 - POLE_GAP_DEG; dec > decFloor; dec -= SAMPLE_DEG) points.push([ra, dec]);
    points.push([ra, decFloor]);
    out.push({ index: lodge.index, ra, points });
  }
  return out;
}

// ---- IAU Boundaries ----

// IAU boundaries are stored on the equinox of B1875, Delporte's own. Precessed parallels are no
// longer parallels, so sample each edge along the coordinate it holds, in that frame, and carry
// every sample to the year drawn.
const BOUNDARY_EPOCH = 1875;

/**
 * The 88 constellation boundaries, in the sky coordinates of a year.
 *
 * @param {{kind: string, from: number[], to: number[]}[]} edges from constellations.iau.json
 * @param {number} year
 * @param {number} decFloor the southern limit of this canvas
 * @returns {number[][][]} polylines of [ra, dec]
 */
export function boundaryPaths(edges, year, decFloor) {
  const m = precessionMatrixBetween(BOUNDARY_EPOCH, year);
  const carry = ([ra, dec]) => {
    const v = raDecToVector(ra, dec);
    const w = [
      m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
      m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
      m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
    ];
    const p = vectorToRaDec(w);
    return [p.ra, p.dec];
  };

  const paths = [];
  for (const edge of edges) {
    let run = [];
    for (const point of sampleEdge(edge)) {
      const here = carry(point);

      // Clip in the sky: past the chart's reach a boundary would be drawn on blank stone.
      if (here[1] < decFloor) {
        if (run.length > 1) paths.push(run);
        run = [];
        continue;
      }
      run.push(here);
    }
    if (run.length > 1) paths.push(run);
  }
  return paths;
}

/** One edge, sampled along whichever coordinate it holds constant in its own frame. */
function sampleEdge(edge) {
  const [ra1, dec1] = edge.from;
  const [ra2, dec2] = edge.to;
  const points = [];
  if (edge.kind === 'M') {
    const steps = Math.max(1, Math.ceil(Math.abs(dec2 - dec1) / SAMPLE_DEG));
    for (let i = 0; i <= steps; i++) points.push([ra1, dec1 + ((dec2 - dec1) * i) / steps]);
    return points;
  }

  // Parallels may run through right ascension zero: step the short way round, never the plain
  // difference.
  const span = ((ra2 - ra1 + 540) % 360) - 180 || (ra2 === ra1 ? 0 : 360);
  const steps = Math.max(1, Math.ceil(Math.abs(span) / SAMPLE_DEG));
  for (let i = 0; i <= steps; i++) points.push([(ra1 + (span * i) / steps + 360) % 360, dec1]);
  return points;
}
