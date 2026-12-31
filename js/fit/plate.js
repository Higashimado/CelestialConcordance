/** plate.js - the similarity laying a chart's plane on its pixels before any point is clicked. */

import { planeToPixel } from './model.js';
import { geoPlaneFor } from './warp.js';

// The catalogue seeds the centre, scale, turn and mirror the reader then adjusts. Candidate stars
// rank by predicted position, so a badly laid sheet offers the wrong stars at every click.

// Median share of a sheet its constellation covers, used when the row states no scale.
const FOOTPRINT_FILL = 0.6;

// The disc of a row stating nothing: the stone's reach past its outer circle, on the short edge.
const ASSUMED_REACH_DEG = 150;

/**
 * Where this chart's own plane falls on its own pixels: exact from an anchor with pxPerDegree,
 * framed from a footprint, else a centred disc.
 *
 * @param {Object} entry the catalogue row
 * @param {number[]} size the image, width and height in pixels
 * @param {number} epoch the year the plane's frame is turned into
 * @returns {{cx: number, cy: number, s: number, phi0: number, chirality: number,
 *            measured: boolean}}
 */
export function plateSimilarity(entry, size, epoch) {
  const chirality = entry?.chirality === 1 ? 1 : -1;
  const anchor = entry?.projection?.anchor;
  const pxPerDegree = entry?.projection?.pxPerDegree;
  const footprint = entry?.footprint;
  if (!footprint && !(anchor && pxPerDegree > 0)) return disc(size, chirality);

  const plane = geoPlaneFor(entry);
  const planeAt = anchor ? (lat) => plane.forward(anchor.lon, lat) : (lat) => plane.fromSky(footprint.ra, lat, epoch);
  const centreLat = anchor ? anchor.lat : footprint.dec;
  const middle = planeAt(centreLat);
  const north = northAt(planeAt, centreLat);
  if (!middle || !Number.isFinite(middle[0]) || !north) return disc(size, chirality);

  // Stand north at mid-sheet up the page; never aim at the plane's origin, since a southern conic's
  // apex is on the other side. chirality -1 takes a half turn, and anchor.turn (clockwise on the
  // page) takes chirality's sign. Wrap into [0, 360): the azimuth slider starts at zero.
  const upright = (Math.atan2(-north[0], north[1]) * 180) / Math.PI + (chirality < 0 ? 180 : 0);
  const phi0 = (((upright + chirality * (anchor?.turn ?? 0)) % 360) + 360) % 360;
  const unit = { cx: 0, cy: 0, s: 1, phi0, chirality };

  if (anchor && pxPerDegree > 0) {
    const at = planeToPixel(middle, unit);
    return {
      cx: anchor.x - pxPerDegree * at[0],
      cy: anchor.y - pxPerDegree * at[1],
      s: pxPerDegree,
      phi0,
      chirality,
      measured: true,
    };
  }

  // Centre the footprint's sky on the paper; without a stated scale, take it from the cap radius.
  const s = pxPerDegree > 0 ? pxPerDegree : (Math.min(size[0], size[1]) / 2 / footprint.radius) * FOOTPRINT_FILL;
  const at = planeToPixel(middle, unit);
  return { cx: size[0] / 2 - s * at[0], cy: size[1] / 2 - s * at[1], s, phi0, chirality, measured: false };
}

/**
 * The plane the chart is registered through, as the readout says it. `measured` is about the law
 * and its parameters, not the pixel placement; a row declaring nothing gets the polar plane.
 */
export function platePlane(entry) {
  const params = {};
  for (const name of ['lat1', 'lat2', 'lon0', 'lat0']) {
    if (Number.isFinite(entry?.projection?.[name])) params[name] = entry.projection[name];
  }
  return { law: entry?.projection?.law || 'azimuthalEquidistant', params, measured: !!entry?.projection };
}

// Step in latitude for differencing two plane points.
const NORTH_STEP_DEG = 0.01;

/** Which way north points on the plane at one latitude, as a direction and not a distance. */
function northAt(planeAt, lat) {
  const up = planeAt(Math.min(89.99, lat + NORTH_STEP_DEG));
  const down = planeAt(Math.max(-89.99, lat - NORTH_STEP_DEG));
  if (!up || !down) return null;
  const n = [up[0] - down[0], up[1] - down[1]];
  return Number.isFinite(n[0]) && Number.isFinite(n[1]) && Math.hypot(n[0], n[1]) > 0 ? n : null;
}

function disc(size, chirality) {
  return {
    cx: size[0] / 2,
    cy: size[1] / 2,
    s: Math.min(size[0], size[1]) / 2 / ASSUMED_REACH_DEG,
    phi0: 0,
    chirality,
    measured: false,
  };
}
