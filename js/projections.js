/** projections.js - the coordinate frames, projection laws and canvases, with their transforms. */

import {
  proj4,
  registerProj4,
  getProjection,
  Projection,
  addProjection,
  addCoordinateTransforms,
  transform,
  fromLonLat,
} from '../vendor/js/cc-vendor.js';

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

// Radius of the polar canvas sphere: arbitrary, Web Mercator's so zoom levels stay familiar.
export const CANVAS_RADIUS = 6378137;

// ---- Polar azimuthal equidistant: the main canvas ----

export const AEQD_CODE = 'CC:AEQD-N';
export const AEQD_DEF = '+proj=aeqd +lat_0=90 +lon_0=0 +R=6378137 +units=m +no_defs';

// Southern limit: leaves a margin past the rubbing's outer circle at declination -55.
export const AEQD_MIN_DEC = -60;

// The same projection in the shape Allmaps wants: it looks a view's code up here first.
export const AEQD_PROJECTION = {
  id: AEQD_CODE,
  name: 'CelestialConcordance polar azimuthal equidistant',
  definition: AEQD_DEF,
};

let _aeqdRegistered = false;

export function registerAeqd() {
  if (_aeqdRegistered) return getProjection(AEQD_CODE);
  proj4.defs(AEQD_CODE, AEQD_DEF);

  // Call register() after every batch of defs(): OpenLayers copies what it sees at that moment.
  registerProj4(proj4);
  const p = getProjection(AEQD_CODE);
  const rho = CANVAS_RADIUS * (90 - AEQD_MIN_DEC) * DEG;
  p.setExtent([-rho, -rho, rho, rho]);
  p.setWorldExtent([-180, AEQD_MIN_DEC, 180, 90]);

  // Keep this: OpenLayers would otherwise measure these fake longitudes on the WGS84 ellipsoid,
  // which degenerates at the pole.
  p.setGetPointResolution((resolution) => resolution);
  _aeqdRegistered = true;
  return p;
}

// ---- Rubbing pixel space ----

export const CHART_CODE = 'CC:CHART-PX';

/**
 * The rubbing's own pixel grid as an OpenLayers projection. Map [x, y] is image pixel [x, -y]:
 * origin top-left, y negative downward, as the OpenLayers IIIF source has it.
 */
export function createChartProjection(width, height) {
  const extent = [0, -height, width, 0];

  // One code per session, so restate the extent on every chart or it keeps the previous bounds.
  const existing = getProjection(CHART_CODE);
  if (existing) {
    existing.setExtent(extent);
    return existing;
  }
  const p = new Projection({ code: CHART_CODE, units: 'pixels', extent, global: false });
  addProjection(p);
  return p;
}

// ---- Helpers ----

/** Fold a right ascension into the [-180, 180) longitude range Web Mercator wants. */
export function wrap180(deg) {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

/** Right ascension and declination to a point on the polar canvas. */
export function toAeqd(raDeg, decDeg) {
  return transform([wrap180(raDeg), decDeg], 'EPSG:4326', AEQD_CODE);
}

/**
 * The polar projection in closed form, without proj4. Keep this the only copy;
 * verifyAeqdAgreement checks it against proj4.
 */
export function aeqdForward(raDeg, decDeg) {
  const rho = CANVAS_RADIUS * (90 - decDeg) * DEG;
  const lambda = wrap180(raDeg) * DEG;
  return [rho * Math.sin(lambda), -rho * Math.cos(lambda)];
}

/** The polar canvas back to right ascension in [0, 360) and declination. */
export function aeqdInverse(x, y) {
  const rho = Math.hypot(x, y);
  const dec = 90 - rho / CANVAS_RADIUS / DEG;
  const ra = Math.atan2(x, -y) / DEG;
  return [((ra % 360) + 360) % 360, dec];
}

/** Right ascension and declination to a point on the Mercator canvas. */
export function toMercator(raDeg, decDeg) {
  return fromLonLat([wrap180(raDeg), decDeg]);
}

// ---- The Plane a Chart Is Fitted In ----

/** Canvas metres per degree of the polar frame. */
export const UNITS_PER_DEGREE = CANVAS_RADIUS * DEG;

/** Fold a longitude into [0, 360), which is the range every inverse below returns. */
function wrap360(deg) {
  return ((deg % 360) + 360) % 360;
}

/**
 * A point at a radius and azimuth, oriented as aeqdForward. Every law with a centre goes through
 * here, so that one chirality value means the same on every chart.
 */
function azimuthal(rho, thetaDeg) {
  const t = thetaDeg * DEG;
  return [rho * Math.sin(t), -rho * Math.cos(t)];
}

/** The azimuth of a point on that plane, in degrees, undoing azimuthal(). */
function azimuthOf(x, y) {
  return Math.atan2(x, -y) / DEG;
}

/**
 * The projections the charts are drawn on. A law maps the chart's own longitude and latitude in
 * degrees (frame and year already applied) to its plane, also in degrees: fitting in canvas metres
 * loses all significance in a cubic. Closed forms; proj4 has no trapezoidal law.
 */
export const SKY_LAWS = {
  // Delegated to aeqdForward, the only copy of this law.
  azimuthalEquidistant: {
    needs: [],
    make: () => ({
      forward: (lon, lat) => {
        const p = aeqdForward(lon, lat);
        return [p[0] / UNITS_PER_DEGREE, p[1] / UNITS_PER_DEGREE];
      },
      inverse: (x, y) => aeqdInverse(x * UNITS_PER_DEGREE, y * UNITS_PER_DEGREE),
    }),
  },

  // Conformal about the pole, scale matching the equidistant law at the centre. lat1 is the pole:
  // 90 by default, -90 for a southern sheet, which fitted in the northern plane has its own
  // middle at infinity.
  stereographic: {
    needs: [],
    takes: ['lat1'],
    make: ({ lat1 = 90 }) => {
      const sign = lat1 < 0 ? -1 : 1;
      return {
        forward: (lon, lat) => azimuthal(sign * 2 * RAD * Math.tan(((90 - sign * lat) * DEG) / 2), sign * lon),
        inverse: (x, y) => {
          const rho = Math.hypot(x, y);
          const lat = 90 - (2 * Math.atan(rho / (2 * RAD))) / DEG;
          return [wrap360(sign * azimuthOf(sign * x, sign * y)), sign * lat];
        },
      };
    },
  },

  // One standard parallel, origin at the apex; lat1 = 90 is exactly the azimuthal law.
  // lon0 places the wrap180 cut at lon0 + 180: keep the sheet from straddling it.
  equidistantConic: {
    needs: ['lat1', 'lon0'],
    make: ({ lat1, lon0 }) => {
      const n = Math.sin(lat1 * DEG);
      const g = RAD / Math.tan(lat1 * DEG) + lat1;
      const sign = n < 0 ? -1 : 1;
      return {
        forward: (lon, lat) => azimuthal(g - lat, n * wrap180(lon - lon0)),
        inverse: (x, y) => {
          const rho = sign * Math.hypot(x, y);
          return [wrap360(lon0 + azimuthOf(sign * x, sign * y) / n), g - rho];
        },
      };
    },
  },

  // The conic's limit near the equator, where G = cot(lat1) * RAD + lat1 grows too large and
  // leaves the numeric range a fit can use.
  equidistantCylindrical: {
    needs: ['lat1', 'lon0'],
    make: ({ lat1, lon0 }) => {
      const k = Math.cos(lat1 * DEG);
      return {
        forward: (lon, lat) => [wrap180(lon - lon0) * k, lat],
        inverse: (x, y) => [wrap360(lon0 + x / k), y],
      };
    },
  },

  // Evenly spaced parallels and straight converging meridians, true along lat1 and lat2 (Bayer's
  // plates). lat0, between them, is where meridians bend on a sheet holding the ecliptic. A change
  // of lon0 is a shear here, which a Helmert cannot absorb.
  trapezoidal: {
    needs: ['lat1', 'lat2', 'lon0'],
    takes: ['lat0'],
    make: ({ lat1, lat2, lon0, lat0 }) => {
      const between = (a, b) => {
        const [ca, cb] = [Math.cos(a * DEG), Math.cos(b * DEG)];
        return (lat) => ca + ((cb - ca) * (lat - a)) / (b - a);
      };
      const joined = Number.isFinite(lat0);
      const upper = between(joined ? lat0 : lat2, joined ? Math.max(lat1, lat2) : lat1);
      const lower = joined ? between(lat0, Math.min(lat1, lat2)) : upper;
      const width = (lat) => (joined && lat < lat0 ? lower(lat) : upper(lat));
      return {
        forward: (lon, lat) => [wrap180(lon - lon0) * width(lat), lat],
        inverse: (x, y) => {
          const k = width(y);
          return [k > 0 ? wrap360(lon0 + x / k) : lon0, y];
        },
      };
    },
  },
};

// Round-trip tolerance in degrees.
const RETURNS_DEG = 1e-5;

/**
 * A law's inverse, null where the plane holds no sky: past its edge an inverse still answers with
 * a far-side place, so go there and back to tell.
 *
 * @param {{forward: function, inverse: function}} law
 * @param {number} x plane degrees
 * @param {number} y plane degrees
 * @param {boolean} [repeats] whether the sky is drawn again past the cut
 * @returns {number[]|null} longitude and latitude in the law's own frame
 */
export function placeOn(law, x, y, repeats = false) {
  const [lon, lat] = law.inverse(x, y);
  if (Math.abs(lat) > 90) return null;
  const back = law.forward(lon, lat);
  return Math.hypot(repeats ? 0 : back[0] - x, back[1] - y) < RETURNS_DEG ? [lon, lat] : null;
}

/** The law of a chart whose catalogue row names none. */
export const DEFAULT_LAW = 'azimuthalEquidistant';

/**
 * Resolve a catalogue row's projection into the pair of functions the fit uses. Throws on an
 * unknown law or missing parameter: a fallback would report the wrong plane as engraver's error.
 *
 * @param {Object} [projection] the row's projection field: a law id and its parameters
 * @returns {{id: string, forward: function, inverse: function}}
 */
export function skyLaw(projection) {
  const id = projection?.law || DEFAULT_LAW;
  const spec = SKY_LAWS[id];
  if (!spec) throw new Error(`unknown projection law: ${id}`);
  const params = {};
  for (const name of spec.needs) {
    const value = projection?.[name];
    if (!Number.isFinite(value)) throw new Error(`the ${id} law needs a finite ${name}`);
    params[name] = value;
  }
  for (const name of spec.takes ?? []) {
    if (Number.isFinite(projection[name])) params[name] = projection[name];
  }
  return { id, ...spec.make(params) };
}

// ---- A Law as a Canvas ----

// A conic's standard parallel may not be nearer the equator than this. The row validator and
// paramsFor MUST apply the same floor.
export const CONIC_FLOOR_DEG = 10;

// Limit on a derived bounding parallel: at the pole a trapezoid edge has zero width.
const PARALLEL_CEILING_DEG = 85;

// Sampling step for a canvas extent, fine enough for a conic's curved far edge.
const EXTENT_STEP_DEG = 2;

/**
 * The box a law puts a band of sky in, found by sampling, in whatever units `forward` returns.
 *
 * @param {function(number, number): number[]} forward longitude and latitude, in degrees
 * @param {number[]} limits the latitudes this canvas holds, floor first
 * @returns {number[]} minX, minY, maxX, maxY
 */
export function canvasExtentOf(forward, limits) {
  const [latMin, latMax] = limits;
  const lonSteps = Math.ceil(360 / EXTENT_STEP_DEG);
  const latSteps = Math.max(1, Math.ceil((latMax - latMin) / EXTENT_STEP_DEG));
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i <= lonSteps; i++) {
    const lon = (360 * i) / lonSteps;
    for (let j = 0; j <= latSteps; j++) {
      const lat = latMin + ((latMax - latMin) * j) / latSteps;
      const p = forward(lon, lat);
      if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
      box[0] = Math.min(box[0], p[0]);
      box[1] = Math.min(box[1], p[1]);
      box[2] = Math.max(box[2], p[0]);
      box[3] = Math.max(box[3], p[1]);
    }
  }
  return box;
}

// Each canvas's current functions, by code: OpenLayers keeps the pair registered first, so a
// change of chart swaps them here.
const canvasLaws = new Map();

/**
 * A sky law registered as an OpenLayers canvas. Pass the same two functions the star layer uses:
 * OpenLayers never checks a transform pair. Never use proj4: its eqdc origin is not the apex.
 *
 * @param {Object} o
 * @param {string} o.code the projection code, one per canvas
 * @param {function(number, number): number[]} o.forward of-date RA and Dec in degrees to canvas
 * @param {function(number, number): number[]} o.inverse back to RA in [0, 360) and Dec
 * @param {number[]} o.extent the canvas coordinates this law reaches
 */
export function registerSkyCanvas({ code, forward, inverse, extent }) {
  canvasLaws.set(code, { forward, inverse });
  const existing = getProjection(code);
  if (existing) {
    // Restate the extent, or a second chart keeps the first one's bounds.
    existing.setExtent(extent);
    return existing;
  }
  const p = new Projection({ code, units: 'm', extent, global: false });

  // Keep this: OpenLayers would otherwise measure on the WGS84 ellipsoid.
  p.setGetPointResolution((resolution) => resolution);
  addProjection(p);
  addCoordinateTransforms(
    'EPSG:4326',
    p,
    (c) => canvasLaws.get(code).forward(c[0], c[1]),
    (c) => {
      const rd = canvasLaws.get(code).inverse(c[0], c[1]);
      return [wrap180(rd[0]), rd[1]];
    }
  );
  return p;
}

/**
 * The parameters a law uses on one chart. Only the law the row declares gets the row's numbers
 * (`measured: true`); the others are derived from the footprint as a framing default.
 *
 * @param {string} lawId a key of SKY_LAWS
 * @param {Object} [entry] the catalogue row
 * @param {{lat0: number, lon0: number, halfSpan: number}} footprint the band of sky the
 *        chart covers, as far as anything here knows it
 * @returns {{params: Object, measured: boolean}}
 */
export function paramsFor(lawId, entry, footprint) {
  const spec = SKY_LAWS[lawId];
  if (!spec) throw new Error(`unknown projection law: ${lawId}`);
  const declared = entry?.projection?.law === lawId;
  const params = {};
  for (const name of spec.needs) {
    params[name] = declared ? entry.projection[name] : derivedParam(name, lawId, footprint);
  }
  for (const name of (declared && spec.takes) || []) {
    if (Number.isFinite(entry.projection[name])) params[name] = entry.projection[name];
  }
  return { params, measured: declared };
}

/** A parameter nobody measured, placed so the canvas frames the chart's own band of sky. */
function derivedParam(name, lawId, footprint) {
  if (name === 'lon0') return footprint.lon0;
  if (lawId === 'trapezoidal') {
    // Clamp the shared centre, never each parallel, so the two stay distinct.
    const reach = PARALLEL_CEILING_DEG - footprint.halfSpan;
    const centre = Math.max(-reach, Math.min(reach, footprint.lat0));
    return name === 'lat1' ? centre - footprint.halfSpan : centre + footprint.halfSpan;
  }
  if (lawId !== 'equidistantConic') return clampLatitude(footprint.lat0);
  const sign = footprint.lat0 < 0 ? -1 : 1;
  return sign * Math.min(PARALLEL_CEILING_DEG, Math.max(CONIC_FLOOR_DEG, Math.abs(footprint.lat0)));
}

function clampLatitude(lat) {
  return Math.max(-PARALLEL_CEILING_DEG, Math.min(PARALLEL_CEILING_DEG, lat));
}
