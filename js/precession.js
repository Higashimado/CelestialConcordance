/** precession.js - IAU 2006 precession and proper motion, J2000.0 to a year's mean equator. */

// IAU 2006 (Capitaine et al. 2003, P03) equatorial precession angles in arcseconds, polynomials
// in Julian centuries from J2000.0. Nutation and frame bias are omitted.
const ZETA = [2.650545, 2306.083227, 0.2988499, 0.01801828, -0.000005971, -0.0000003173];
const Z = [-2.650545, 2306.077181, 1.0927348, 0.01826837, -0.000028596, -0.0000002904];
const THETA = [0, 2004.191903, -0.4294934, -0.04182264, -0.000007089, -0.0000001274];

// Years answerable for: P03 stays within about 3 arcseconds of INPOP06 five millennia from J2000
// (Fienga); past that the comparison says nothing.
export const PRECESSION_YEARS = [-3000, 7000];

/** Whether the precession model is answerable for this year. */
export function withinPrecessionRange(year) {
  return Number.isFinite(year) && year >= PRECESSION_YEARS[0] && year <= PRECESSION_YEARS[1];
}

const ARCSEC_TO_DEG = 1 / 3600;
const MAS_TO_RAD = Math.PI / (180 * 3600 * 1000);
const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

function _poly(c, t) {
  let v = 0;
  for (let i = c.length - 1; i >= 0; i--) v = v * t + c[i];
  return v;
}

// ---- Angles and matrix ----

/**
 * The three equatorial precession angles for a year.
 * @param {number} year Julian year, fractional allowed. Never route it through Date, which maps
 *        years 0..99 to 1900..1999.
 * @returns {{zetaA: number, zA: number, thetaA: number}} degrees
 */
export function precessionAngles(year) {
  const t = (year - 2000) / 100;
  return {
    zetaA: _poly(ZETA, t) * ARCSEC_TO_DEG,
    zA: _poly(Z, t) * ARCSEC_TO_DEG,
    thetaA: _poly(THETA, t) * ARCSEC_TO_DEG,
  };
}

/**
 * The rotation carrying a J2000.0 mean-equator vector to the mean equator of `year`.
 * Composition is Rz(-z) * Ry(theta) * Rz(-zeta), the standard equatorial form.
 * @param {number} year
 * @returns {Float64Array} nine elements, row-major
 */
export function precessionMatrixJ2000ToDate(year) {
  const { zetaA, zA, thetaA } = precessionAngles(year);
  const cz = Math.cos(zetaA * DEG);
  const sz = Math.sin(zetaA * DEG);
  const ct = Math.cos(thetaA * DEG);
  const st = Math.sin(thetaA * DEG);
  const cZ = Math.cos(zA * DEG);
  const sZ = Math.sin(zA * DEG);

  const m = new Float64Array(9);
  m[0] = cZ * ct * cz - sZ * sz;
  m[1] = -cZ * ct * sz - sZ * cz;
  m[2] = -cZ * st;
  m[3] = sZ * ct * cz + cZ * sz;
  m[4] = -sZ * ct * sz + cZ * cz;
  m[5] = -sZ * st;
  m[6] = st * cz;
  m[7] = -st * sz;
  m[8] = ct;
  return m;
}

export function transposeMatrix(m) {
  const o = new Float64Array(9);
  o[0] = m[0];
  o[1] = m[3];
  o[2] = m[6];
  o[3] = m[1];
  o[4] = m[4];
  o[5] = m[7];
  o[6] = m[2];
  o[7] = m[5];
  o[8] = m[8];
  return o;
}

export function applyMatrix(m, v) {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

// ---- Spherical conversion ----

export function raDecToVector(raDeg, decDeg) {
  const a = raDeg * DEG;
  const d = decDeg * DEG;
  const cd = Math.cos(d);
  return [cd * Math.cos(a), cd * Math.sin(a), Math.sin(d)];
}

export function vectorToRaDec(v) {
  const r = Math.hypot(v[0], v[1], v[2]);
  let ra = Math.atan2(v[1], v[0]) * RAD;
  if (ra < 0) ra += 360;
  return { ra, dec: Math.asin(v[2] / r) * RAD };
}

// ---- Proper motion ----

/**
 * Carry a star along its proper motion in the J2000.0 frame, on the unit sphere: stepping right
 * ascension divides by cos(dec) and blows up near the pole. Radial velocity is ignored.
 *
 * @param {number} raDeg J2000.0 right ascension, degrees
 * @param {number} decDeg J2000.0 declination, degrees
 * @param {number} pmRaMasYr mu_alpha*, already carrying cos(dec), mas/yr
 * @param {number} pmDecMasYr mu_delta, mas/yr
 * @param {number} year target Julian year
 * @returns {{ra: number, dec: number}} still on the J2000.0 equator
 */
export function properMotionJ2000(raDeg, decDeg, pmRaMasYr, pmDecMasYr, year) {
  const dt = year - 2000;
  if (!dt || (!pmRaMasYr && !pmDecMasYr)) return { ra: raDeg, dec: decDeg };
  const a = raDeg * DEG;
  const d = decDeg * DEG;
  const sa = Math.sin(a);
  const ca = Math.cos(a);
  const sd = Math.sin(d);
  const cd = Math.cos(d);
  const p = [cd * ca, cd * sa, sd];
  const east = [-sa, ca, 0];
  const north = [-sd * ca, -sd * sa, cd];
  const mra = (pmRaMasYr || 0) * MAS_TO_RAD * dt;
  const mdec = (pmDecMasYr || 0) * MAS_TO_RAD * dt;
  return vectorToRaDec([
    p[0] + east[0] * mra + north[0] * mdec,
    p[1] + east[1] * mra + north[1] * mdec,
    p[2] + east[2] * mra + north[2] * mdec,
  ]);
}

// ---- Combined ----

/**
 * A catalogue star's place on the mean equator and equinox of a year. Apply proper motion first,
 * in the J2000.0 frame, then precess.
 *
 * @param {number} raDeg J2000.0 right ascension, degrees
 * @param {number} decDeg J2000.0 declination, degrees
 * @param {number} pmRaMasYr mas/yr, carrying cos(dec)
 * @param {number} pmDecMasYr mas/yr
 * @param {number} year target Julian year
 * @param {Float64Array} [matrix] precomputed for the year; pass it when looping over a catalogue
 * @returns {{ra: number, dec: number}} degrees, right ascension in [0, 360)
 */
export function equatorialOfDate(raDeg, decDeg, pmRaMasYr, pmDecMasYr, year, matrix) {
  const moved = properMotionJ2000(raDeg, decDeg, pmRaMasYr, pmDecMasYr, year);
  const m = matrix || precessionMatrixJ2000ToDate(year);
  return vectorToRaDec(applyMatrix(m, raDecToVector(moved.ra, moved.dec)));
}

/** The inverse rotation, of-date back to J2000.0. Proper motion is not undone. */
export function equatorialJ2000FromDate(raDeg, decDeg, year) {
  const m = transposeMatrix(precessionMatrixJ2000ToDate(year));
  return vectorToRaDec(applyMatrix(m, raDecToVector(raDeg, decDeg)));
}

/**
 * The rotation from the mean equator of `fromYear` to that of `toYear`, through J2000.0. For
 * directions already carried to a date; no proper motion.
 */
export function precessionMatrixBetween(fromYear, toYear) {
  const toDate = precessionMatrixJ2000ToDate(toYear);
  const fromDate = transposeMatrix(precessionMatrixJ2000ToDate(fromYear));
  const m = new Float64Array(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      for (let k = 0; k < 3; k++) m[3 * r + c] += toDate[3 * r + k] * fromDate[3 * k + c];
    }
  }
  return m;
}

/**
 * One position carried from the mean equator of one year to that of another.
 * @param {Float64Array} [matrix] precomputed for the pair; pass it when looping over points
 * @returns {{ra: number, dec: number}} degrees, right ascension in [0, 360)
 */
export function equatorialBetween(raDeg, decDeg, fromYear, toYear, matrix) {
  const m = matrix || precessionMatrixBetween(fromYear, toYear);
  return vectorToRaDec(applyMatrix(m, raDecToVector(raDeg, decDeg)));
}

/**
 * Where the celestial pole of `year` sits in J2000.0 coordinates. The value for 1052 is published
 * in Stellarium's Song dynasty sky culture.
 */
export function poleOfDateInJ2000(year) {
  return vectorToRaDec(applyMatrix(transposeMatrix(precessionMatrixJ2000ToDate(year)), [0, 0, 1]));
}

// ---- Obliquity ----

/** Mean obliquity of the ecliptic, IAU 2006, degrees. Take it at the year shown, not today. */
export function meanObliquity(year) {
  const t = (year - 2000) / 100;
  const arcsec = _poly([84381.406, -46.836769, -0.0001831, 0.0020034, -0.000000576, -0.0000000434], t);
  return arcsec * ARCSEC_TO_DEG;
}
