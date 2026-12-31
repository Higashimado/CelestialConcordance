/** asterisms.js - the lines a sky culture draws between its own stars. */

// A figure is chains of HIP numbers, drawn as straight chords between its own stars, never great
// circles: they are laid over lines an engraver cut straight.

/**
 * The figures of one sky culture at the year already precessed. A chain reaching a star the
 * catalogue lacks breaks there: a line past a missing vertex would draw a shape nobody drew.
 *
 * @param {{lines: number[][]}[]} groups asterisms or constellations
 * @param {import('./star-catalog.js').StarCatalog} catalog
 * @param {Float64Array} sky positions of date, from positionsForYear
 * @returns {number[][][]} polylines of [ra, dec]
 */
export function asterismPaths(groups, catalog, sky) {
  const paths = [];
  for (const group of groups) {
    for (const line of group.lines || []) {
      let run = [];
      for (const hip of line) {
        const i = catalog.byHip.get(hip);
        if (i === undefined) {
          if (run.length > 1) paths.push(run);
          run = [];
          continue;
        }
        run.push([sky[2 * i], sky[2 * i + 1]]);
      }
      if (run.length > 1) paths.push(run);
    }
  }
  return paths;
}
