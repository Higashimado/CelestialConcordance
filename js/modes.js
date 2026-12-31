/** modes.js - the canvases a chart can be read on: a projection and its sky-to-canvas function. */

import { View, getCenter, transform, fromLonLat, toLonLat } from '../vendor/js/cc-vendor.js';
import {
  AEQD_CODE,
  AEQD_MIN_DEC,
  CONIC_FLOOR_DEG,
  SKY_LAWS,
  UNITS_PER_DEGREE,
  aeqdForward,
  canvasExtentOf,
  paramsFor,
  placeOn,
  registerAeqd,
  registerSkyCanvas,
  wrap180,
} from './projections.js';
import { latFloorFor } from './chart-seed.js';
import { deskPadding, deskSize } from './desk.js';
import { skyToPixel } from './fit/model.js';
import { geoPlaneFor } from './fit/warp.js';
import { ECLIPTIC, fromFrame, toFrame } from './sky-frame.js';

// SKY_LAWS serves as fit plane and as canvas, from one implementation. OpenLayers never checks a
// transform pair, so register no law through proj4 except the verified polar one.

// Web Mercator stops short of the poles.
const MERCATOR_MAX_DEC = 85;

// Reach in polar distance when the chart states none: past the stone's outer circle at 145.
const DEFAULT_REACH_DEG = 150;

// How many times smaller than it opens a canvas may be drawn.
const SMALLEST = 2;

// Masks stop short of the pole: a ring drawn at it has no area and breaks the clip path.
export const POLE_LIMIT = 89.99;

// Latitude either side of its standard parallel a conic canvas holds, so the sheet frames well.
const CONIC_REACH_DEG = 70;

// Southern limit of a stereographic canvas: the polar canvas's radius, not its polar distance.
const STEREOGRAPHIC_MIN_DEC = 90 - 2 * Math.atan(((90 - AEQD_MIN_DEC) * Math.PI) / 360) * (180 / Math.PI);

// Margin past a trapezoid's bounding parallels, so the sheet's edge shows.
const TRAPEZOID_MARGIN_DEG = 10;

// Widest half span a derived footprint may claim.
const MAX_HALF_SPAN_DEG = 60;

// Sky canvases in menu order. Never rename an id: control point files record it.
const SKY_CANVASES = [
  { id: 'aeqd', law: 'azimuthalEquidistant' },
  { id: 'stereographic', law: 'stereographic' },
  { id: 'equidistantConic', law: 'equidistantConic' },
  { id: 'equidistantCylindrical', law: 'equidistantCylindrical' },
  { id: 'trapezoidal', law: 'trapezoidal' },
];

/** The canvas id a law is offered under. Name laws through this so readout and menu agree. */
export function canvasIdFor(lawId) {
  const canvas = SKY_CANVASES.find((c) => c.law === lawId);
  return canvas ? canvas.id : lawId;
}

/** Whether a canvas is a disc about a pole, with every hour a straight line out of its middle. */
export const isRound = (id) => id === 'aeqd' || id === 'stereographic';

/**
 * @typedef {Object} Mode
 * @property {string} id
 * @property {string|null} law the SKY_LAWS key, null for chart pixels and Web Mercator
 * @property {Object|null} params the law's parameters on this chart
 * @property {boolean} measured whether they were read off this chart or derived to frame it
 * @property {number[]} decLimits the declinations this canvas holds, floor first
 * @property {string} code the projection this canvas draws in
 * @property {function(): View} makeView
 * @property {function(Map): void} [frame] open the canvas on its picture, clear of the desk
 * @property {function(Map): void} [holdZoom] set how far out it may be drawn; call on resize
 * @property {function(number, number): (number[]|null)} project of-date right ascension and
 *           declination in degrees to canvas coordinates, null off the canvas
 * @property {function(number, number): (number[]|null)} place the same from longitude and latitude
 *           about the chart's pole, for the grid and mask
 * @property {function(number, number): number[]} [forward] project without the cull, for transform
 *           registration: OpenLayers asks beyond the extent, and NaN there loses a tile
 * @property {function(number, number): number[]} [toSky] the way back, absent on the chart canvas
 * @property {function(number, number): (number[]|null)} [skyAt] toSky, null past the law's edge
 * @property {boolean} wrapX
 * @property {boolean} warpsChart whether the chart is warped onto this canvas
 */

/**
 * @param {Object} chart the record from js/chart-source.js
 * @param {Object} model current() gives the geometry; toPixel(ra, dec), if set, maps sky to image
 * @param {Object} [seed] opening geometry from js/chart-seed.js: reach and southern limit
 * @param {Object} [entry] the catalogue row, which declares the law the chart was drawn on
 */
export function createModes(chart, model, seed, entry) {
  const aeqd = registerAeqd();
  const reachDeg = seed?.reachDeg ?? DEFAULT_REACH_DEG;

  // Open on the engraved disc, a small part of the mounted scroll.
  const p = model.current();

  // Held to the sheet: one constellation covers only a few degrees of the reach.
  const paper = entry?.sheet ? [entry.sheet[0], -entry.sheet[3], entry.sheet[2], -entry.sheet[1]] : chart.extent;
  const discRadius = p.s * reachDeg;
  const disc = [p.cx - discRadius, -(p.cy + discRadius), p.cx + discRadius, -(p.cy - discRadius)];
  const opening = [
    Math.max(disc[0], paper[0]),
    Math.max(disc[1], paper[1]),
    Math.min(disc[2], paper[2]),
    Math.min(disc[3], paper[3]),
  ];
  const openingExtent = opening[0] < opening[2] && opening[1] < opening[3] ? opening : paper;

  // Canvases bypassing the fitted model need the chart's pole, the plane the warp and residual
  // arrows are in. The frame cannot change under a chart, since changing chart reloads.
  const frame = p.frame;
  const inFrame = (ra, dec) => (frame === ECLIPTIC ? toFrame(ra, dec, model.current().epoch, ECLIPTIC) : [ra, dec]);
  const outFrame = (lon, lat) =>
    frame === ECLIPTIC ? fromFrame(lon, lat, model.current().epoch, ECLIPTIC) : [lon, lat];

  const footprint = footprintOf(entry, seed);
  const plane = geoPlaneFor(entry);

  // What the plate draws: its paper, and on a hemisphere the inside of its rim.
  const onPlate = ([x, y], ra, dec) => {
    if (x < paper[0] || x > paper[2] || y < paper[1] || y > paper[3]) return false;
    if (!entry?.rim) return true;
    const lat = inFrame(ra, dec)[1];
    return 90 - (entry.rim.pole === 'south' ? -lat : lat) <= entry.rim.radius;
  };

  const modes = {
    // The rubbing's own pixel grid.
    chart: {
      id: 'chart',
      law: null,
      params: null,
      measured: false,
      decLimits: [-90, POLE_LIMIT],
      code: chart.projection.getCode(),
      wrapX: false,
      warpsChart: false,
      makeView: () =>
        new View({
          projection: chart.projection,
          resolutions: [...chart.resolutions],
          extent: chart.extent,
          center: [p.cx, -p.cy],
          resolution: chart.resolutions[3],
          constrainOnlyCenter: true,
          showFullExtent: true,
        }),
      // Frame after the view is attached: a detached view has no size to fit against.
      ...framing(openingExtent, isRound(canvasIdFor(plane.law))),
      // Project through the chart's own plane: a sheet drawn on a conic does not land on its
      // stars through the polar plane.
      project(ra, dec) {
        const px = model.toPixel ? model.toPixel(ra, dec) : skyToPixel(ra, dec, model.current(), plane);
        const at = px && [px[0], -px[1]];
        return at && onPlate(at, ra, dec) ? at : null;
      },
      place: (lon, lat) => modes.chart.project(...outFrame(lon, lat)),
    },
  };

  for (const canvas of SKY_CANVASES) {
    modes[canvas.id] = skyMode(canvas, { aeqd, entry, footprint, inFrame, outFrame });
  }

  // Mercator is a canvas and never a fit plane (the pole is at infinity), so it is not in SKY_LAWS.
  modes.mercator = {
    id: 'mercator',
    law: null,
    params: null,
    measured: false,
    decLimits: [-MERCATOR_MAX_DEC, MERCATOR_MAX_DEC],
    code: 'EPSG:3857',
    wrapX: true,
    warpsChart: true,
    makeView: () =>
      new View({
        projection: 'EPSG:3857',
        center: fromLonLat([0, 0]),
        zoom: 2,
        minZoom: 2 - Math.log2(SMALLEST),
        multiWorld: true,
      }),
    forward(ra, dec) {
      const [lon, lat] = inFrame(ra, dec);
      return fromLonLat([wrap180(lon), lat]);
    },
    place(lon, lat) {
      if (lat > MERCATOR_MAX_DEC || lat < -MERCATOR_MAX_DEC) return null;
      return fromLonLat([wrap180(lon), lat]);
    },
    project(ra, dec) {
      return modes.mercator.place(...inFrame(ra, dec));
    },
    toSky(x, y) {
      const ll = toLonLat([x, y]);
      return outFrame(ll[0], ll[1]);
    },
    skyAt: (x, y) => modes.mercator.toSky(x, y),
  };

  return modes;
}

/**
 * Hold a view to no less than a set part of its opening size. Only the floor moves: star size and
 * grid spacing are read off the zoom numbering.
 *
 * @param {View} view
 * @param {number[]} extent the picture it opens on
 * @param {number[]} room the pixels left clear for that picture, across and down
 */
export function holdZoom(view, extent, room) {
  const least = SMALLEST * view.getResolutionForExtent(extent, room);
  const zoom = view.getZoomForResolution(least);

  // OpenLayers looks a ladder's floor up by zoom, and this one falls between two rungs.
  const ladder = view.getResolutions();
  if (ladder) ladder[zoom] = least;
  view.setMinZoom(zoom);
}

/**
 * How much heavier the sky's marks are drawn than at opening: the square root of the enlargement.
 *
 * @param {View} view one whose floor holdZoom has set
 * @returns {number} 1 at the opening size and below it
 */
export function growthOf(view) {
  return Math.sqrt(Math.max(1, view.getMaxResolution() / SMALLEST / view.getResolution()));
}

/** How a canvas opens on its picture, and how far out from there it goes. */
function framing(extent, round) {
  const aspect = (extent[2] - extent[0]) / (extent[3] - extent[1]);
  const hold = (map) => {
    if (!map.getSize()?.[0] || !map.getSize()[1]) return;
    const size = deskSize(map.getSize());
    const [top, right, bottom, left] = deskPadding(size, round, aspect);
    const room = [Math.max(1, size[0] - left - right), Math.max(1, size[1] - top - bottom)];
    holdZoom(map.getView(), extent, room);
  };
  return {
    holdZoom: hold,
    frame(map) {
      hold(map);
      const size = deskSize(map.getSize());
      map.getView().fit(extent, { padding: deskPadding(size, round, aspect), size });
    },
  };
}

/**
 * One law, registered as a canvas in the chart's frame. Laws are in degrees; scale them here by
 * UNITS_PER_DEGREE so resolution and rotation carry across canvases.
 */
function skyMode({ id, law: lawId }, { aeqd, entry, footprint, inFrame, outFrame }) {
  const { params, measured } = paramsFor(lawId, entry, footprint);
  const law = SKY_LAWS[lawId].make(params);
  const limits = limitsFor(lawId, params, law);

  const plane = (lon, lat) => {
    const q = law.forward(lon, lat);
    return [q[0] * UNITS_PER_DEGREE, q[1] * UNITS_PER_DEGREE];
  };

  // project and place cull, forward does not: OpenLayers asks about extent corners, and a NaN
  // there costs a whole tile.
  const forward = (ra, dec) => plane(...inFrame(ra, dec));
  const place = (lon, lat) => (lat < limits[0] || lat > limits[1] ? null : plane(lon, lat));
  const project = (ra, dec) => place(...inFrame(ra, dec));

  const toSky = (x, y) => {
    const f = law.inverse(x / UNITS_PER_DEGREE, y / UNITS_PER_DEGREE);
    return outFrame(f[0], f[1]);
  };

  // Only a cylindrical canvas repeats; a second copy would overlay an azimuthal or conic one.
  const wrapX = lawId === 'equidistantCylindrical';

  const skyAt = (x, y) => {
    const f = placeOn(law, x / UNITS_PER_DEGREE, y / UNITS_PER_DEGREE, wrapX);
    return f && outFrame(f[0], f[1]);
  };

  // The polar canvas is registered through proj4, checked at boot by verifyAeqdAgreement.
  const projection =
    lawId === 'azimuthalEquidistant'
      ? aeqd
      : registerSkyCanvas({
          code: 'CC:SKY-' + id,
          forward,
          inverse: toSky,
          // Sample the law itself: the frame would make the box depend on the year.
          extent: canvasExtentOf(plane, limits),
        });

  const extent = projection.getExtent();

  return {
    id,
    law: lawId,
    params,
    measured,
    decLimits: limits,
    code: projection.getCode(),
    wrapX,
    warpsChart: true,
    makeView: () =>
      new View({
        projection,
        extent,
        center: getCenter(extent),
        zoom: 2,
        constrainOnlyCenter: true,
        showFullExtent: true,
        enableRotation: true,
        multiWorld: wrapX,
      }),
    ...framing(extent, isRound(id)),
    forward,
    project,
    place,
    toSky,
    skyAt,
  };
}

// Footprints are equatorial caps, turned into the chart's frame at J2000: framing is unmeasured,
// so the obliquity's drift does not matter.
const FOOTPRINT_EPOCH = 2000;

function capInFrame(entry) {
  const cap = entry?.footprint;
  const frame = entry?.frame;
  if (!cap || !frame || frame === 'equatorial') return cap;
  if (!Number.isFinite(cap.ra) || !Number.isFinite(cap.dec)) return cap;
  const [lon, lat] = toFrame(cap.ra, cap.dec, FOOTPRINT_EPOCH, frame);
  return { ra: lon, dec: lat, radius: cap.radius };
}

/** The band of sky a chart covers: declared parallels, else the footprint cap, else the seed. */
export function footprintOf(entry, seed) {
  const declared = entry?.projection;
  const cap = capInFrame(entry);
  const floor = seed ? latFloorFor(seed) : 90 - DEFAULT_REACH_DEG;
  const lat0 = Number.isFinite(declared?.lat1)
    ? Number.isFinite(declared?.lat2)
      ? (declared.lat1 + declared.lat2) / 2
      : declared.lat1
    : Number.isFinite(cap?.dec)
      ? cap.dec
      : (floor + 90) / 2;
  const span = Number.isFinite(cap?.radius) ? cap.radius : (90 - floor) / 2;
  return {
    lat0,
    lon0: Number.isFinite(declared?.lon0) ? declared.lon0 : Number.isFinite(cap?.ra) ? cap.ra : 0,
    halfSpan: Math.max(CONIC_FLOOR_DEG, Math.min(MAX_HALF_SPAN_DEG, span)),
  };
}

/** The latitudes one law's canvas holds, which is a different question for each of them. */
function limitsFor(lawId, params, law) {
  if (lawId === 'azimuthalEquidistant') return [AEQD_MIN_DEC, POLE_LIMIT];
  if (lawId === 'stereographic') {
    return params.lat1 < 0 ? [-POLE_LIMIT, -STEREOGRAPHIC_MIN_DEC] : [STEREOGRAPHIC_MIN_DEC, POLE_LIMIT];
  }
  if (lawId === 'equidistantConic') {
    // Opened flat on the south pole it is the polar canvas about the other pole, and it
    // reaches as far.
    if (params.lat1 === -90) return [-POLE_LIMIT, -AEQD_MIN_DEC];
    return [Math.max(-POLE_LIMIT, params.lat1 - CONIC_REACH_DEG), Math.min(POLE_LIMIT, params.lat1 + CONIC_REACH_DEG)];
  }
  if (lawId === 'equidistantCylindrical') return [-POLE_LIMIT, POLE_LIMIT];

  // A trapezoid's width is linear outside its parallels and reaches zero, then turns inside out.
  // A quarter turn from the central meridian, x carries the width's sign.
  const inner = Math.min(params.lat1, params.lat2);
  const outer = Math.max(params.lat1, params.lat2);
  const opens = (lat) => law.forward(params.lon0 + 90, lat)[0] > 0;
  let floor = Math.max(-POLE_LIMIT, inner - TRAPEZOID_MARGIN_DEG);
  let ceiling = Math.min(POLE_LIMIT, outer + TRAPEZOID_MARGIN_DEG);
  while (floor < inner && !opens(floor)) floor += 1;
  while (ceiling > outer && !opens(ceiling)) ceiling -= 1;
  return [floor, ceiling];
}

/** The sky canvas a chart opens on: its declared law's, else the polar one. */
export function presetSkyMode(entry) {
  const declared = entry?.projection?.law;
  if (!declared) return 'aeqd';
  const canvas = SKY_CANVASES.find((c) => c.law === declared);
  return canvas ? canvas.id : 'aeqd';
}

/**
 * Check the proj4 polar projection against the closed form the star layer uses. Every other law
 * has the closed form alone.
 */
export function verifyAeqdAgreement() {
  registerAeqd();
  let worst = 0;
  for (const ra of [0, 37, 120, 251, 359]) {
    for (const dec of [-55, -10, 20, 60, 89]) {
      const viaProj4 = transform([wrap180(ra), dec], 'EPSG:4326', AEQD_CODE);
      const closed = aeqdForward(ra, dec);
      worst = Math.max(worst, Math.hypot(viaProj4[0] - closed[0], viaProj4[1] - closed[1]));
    }
  }
  return worst;
}

// ---- Canvas limits ----

/**
 * The declinations a canvas can hold, used by grid and mask; the chart's own limit is separate.
 *
 * @returns {number[]} floor and ceiling, in degrees
 */
export function decLimits(mode) {
  return mode.decLimits;
}
