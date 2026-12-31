/** sky-frame.js - which pole a chart is drawn about, and the rotation from the equator to it. */

import { meanObliquity } from './precession.js';

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

// The two poles charts are drawn about: the gaitu charts are equatorial, and the Ptolemaic sheets
// of Bayer, Hevelius and Duerer are ecliptic.
export const EQUATORIAL = 'equatorial';
export const ECLIPTIC = 'ecliptic';

/** The frame a catalogue row is drawn in; absent means equatorial. */
export function frameOf(entry) {
  return entry?.frame === ECLIPTIC ? ECLIPTIC : EQUATORIAL;
}

/**
 * Equatorial coordinates of a date to the chart's own frame. Call it from inside a projection:
 * the layers always speak right ascension and declination of date. The north celestial pole
 * comes out at longitude 90, latitude 90 minus the obliquity.
 *
 * @param {number} raDeg right ascension on the mean equator of the year
 * @param {number} decDeg declination on the same equator
 * @param {number} year the Julian year, which fixes the obliquity
 * @param {string} frame EQUATORIAL or ECLIPTIC
 * @returns {number[]} longitude in [0, 360) and latitude, degrees
 */
export function toFrame(raDeg, decDeg, year, frame) {
  if (frame !== ECLIPTIC) return [raDeg, decDeg];
  return rotateAboutX(raDeg, decDeg, meanObliquity(year) * DEG);
}

/**
 * The chart's own frame back to equatorial coordinates of the same date.
 *
 * @returns {number[]} right ascension in [0, 360) and declination, degrees
 */
export function fromFrame(lonDeg, latDeg, year, frame) {
  if (frame !== ECLIPTIC) return [lonDeg, latDeg];
  return rotateAboutX(lonDeg, latDeg, -meanObliquity(year) * DEG);
}

/**
 * Turn a direction about the x axis, at the equinox; a positive angle carries the equator onto the
 * ecliptic. Keep it on unit vectors: the spherical formulae divide by cos(lat), zero at the pole.
 */
function rotateAboutX(lonDeg, latDeg, angle) {
  const lon = lonDeg * DEG;
  const lat = latDeg * DEG;
  const cosLat = Math.cos(lat);
  const x = cosLat * Math.cos(lon);
  const y = cosLat * Math.sin(lon);
  const z = Math.sin(lat);
  const cs = Math.cos(angle);
  const sn = Math.sin(angle);
  const y2 = y * cs + z * sn;
  const z2 = -y * sn + z * cs;
  const out = Math.atan2(y2, x) * RAD;
  return [((out % 360) + 360) % 360, Math.asin(Math.max(-1, Math.min(1, z2))) * RAD];
}
