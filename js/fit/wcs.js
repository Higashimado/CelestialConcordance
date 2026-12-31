/** wcs.js - a solved chart written as FITS World Coordinate System keywords. */

import { Matrix, QrDecomposition } from '../../vendor/js/cc-vendor.js';
import { SKY_LAWS } from '../projections.js';
import { ECLIPTIC } from '../sky-frame.js';

// A chart's law plane in degrees is FITS intermediate world coordinates: polar equidistant
// [pd sin lon, -pd cos lon] is ARC at the pole with native longitude lon - CRVAL1, so a similarity
// alone writes the header. Calabretta & Greisen 2002.

// Law name to FITS projection code.
const CODES = {
  azimuthalEquidistant: 'ARC',
  stereographic: 'STG',
  equidistantConic: 'COD',
  equidistantCylindrical: 'CAR',
  // Do not add the trapezoidal law: its linear meridian taper matches no standard projection.
};

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

/**
 * The chart's plane inside the standard's: the standard puts a conic's origin at the reference
 * parallel (here the apex), and leaves the cylindrical cos(lat1) to the scale (here in longitude).
 *
 * @returns {{crval: number[], scale: number[], offset: number[], pv: Object}}
 *          `scale` and `offset` carry the chart's plane to the standard's, per axis.
 */
function framing(lawId, params) {
  if (lawId === 'azimuthalEquidistant' || lawId === 'stereographic') {
    // Keep LONPOLE 180 at both poles: the standard's default turns a northern header by 180 deg.
    return { crval: [0, params.lat1 < 0 ? -90 : 90], scale: [1, 1], offset: [0, 0], pv: { LONPOLE: 180 } };
  }
  if (lawId === 'equidistantConic') {
    // Distance from the reference parallel to the apex along the centre line.
    const apex = RAD / Math.tan(params.lat1 * DEG);
    return {
      crval: [params.lon0, params.lat1],
      scale: [1, 1],
      offset: [0, apex],
      // One standard parallel, so no spread.
      pv: { PV2_1: params.lat1, PV2_2: 0 },
    };
  }
  if (lawId === 'equidistantCylindrical') {
    return { crval: [params.lon0, 0], scale: [1 / Math.cos(params.lat1 * DEG), 1], offset: [0, 0], pv: {} };
  }
  return null;
}

/**
 * The keywords that describe a solved chart, or null when the standard cannot describe it.
 *
 * @param {Object} o
 * @param {import('./model.js').GaituParams} o.params the four numbers and the handedness
 * @param {number} o.height image height in pixels; FITS counts rows from the bottom
 * @param {string} [o.law] the law the chart is drawn on; polar azimuthal by default
 * @param {Object} [o.lawParams] that law's parameters, as the catalogue row states them
 * @param {string} [o.frame] the pole the chart is drawn about
 * @returns {{keywords: Object, note: string}|{keywords: null, reason: string}}
 */
export function wcsFor({ params, height, law = 'azimuthalEquidistant', lawParams = {}, frame }) {
  const code = CODES[law];
  if (!code) return { keywords: null, reason: `the standard has no projection for the ${law} law` };
  if (!SKY_LAWS[law]) return { keywords: null, reason: `unknown projection law: ${law}` };
  const { cx, cy, s, phi0, chirality, epoch } = params;
  if (![cx, cy, s, phi0, epoch].every(Number.isFinite) || !(s > 0)) {
    return { keywords: null, reason: 'the chart is not solved' };
  }

  // No projection code or distortion convention carries the radial terms a1 and a2.
  if (params.a1 || params.a2) {
    return { keywords: null, reason: 'the radial law is not linear, which no projection code states' };
  }
  const fit = framing(law, lawParams);
  if (!fit) return { keywords: null, reason: `no framing for the ${law} law` };

  // Pixel offsets to the chart's plane: the model's similarity inverted, FITS rows counting up.
  const c = Math.cos(phi0 * DEG);
  const n = Math.sin(phi0 * DEG);
  const k = chirality < 0 ? -1 : 1;
  const b = [c / s, (-k * n) / s, n / s, (k * c) / s];

  // Carry into the standard's plane.
  const cd = {
    CD1_1: fit.scale[0] * b[0],
    CD1_2: fit.scale[0] * b[1],
    CD2_1: fit.scale[1] * b[2],
    CD2_2: fit.scale[1] * b[3],
  };

  // The reference pixel is where the standard's plane reads zero; for a conic it is off the paper.
  const plane = [-fit.offset[0] / fit.scale[0], -fit.offset[1] / fit.scale[1]];
  const refX = cx + s * (plane[0] * c + plane[1] * n);
  const refY = cy + k * s * (plane[0] * n - plane[1] * c);

  const [lonKey, latKey] = frame === ECLIPTIC ? ['ELON', 'ELAT'] : ['RA--', 'DEC-'];
  const keywords = {
    WCSAXES: 2,
    CTYPE1: `${lonKey.padEnd(4, '-')}-${code}`,
    CTYPE2: `${latKey.padEnd(4, '-')}-${code}`,
    CUNIT1: 'deg',
    CUNIT2: 'deg',
    CRVAL1: fit.crval[0],
    CRVAL2: fit.crval[1],
    // One based, rows counted from the bottom.
    CRPIX1: refX + 1,
    CRPIX2: height - refY,
    ...cd,
    ...fit.pv,
    // Mean equator and equinox of the chart's year; nutation and frame bias are omitted.
    RADESYS: 'FK5',
    EQUINOX: epoch,
  };
  return { keywords, note: `${code} on the mean equator and equinox of ${epoch}` };
}

/** The keywords as the 80-column card images of a FITS header. */
export function wcsCards(keywords) {
  if (!keywords) return [];
  return Object.entries(keywords).map(([key, value]) => {
    const written = typeof value === 'string' ? `'${value.padEnd(8)}'` : formatNumber(value);
    return `${key.padEnd(8)}= ${String(written).padStart(20)}`.padEnd(80);
  });
}

function formatNumber(value) {
  if (Number.isInteger(value)) return String(value);

  // Twelve decimals keep sub-pixel accuracy on an image tens of thousands of pixels across.
  return value.toExponential(12);
}

// ---- Distortion ----

/**
 * A polynomial warp as SIP: its linear part goes in CD, the rest in A_p_q and B_p_q. Exact only
 * because warps are fitted in the law plane in degrees, never Web Mercator. The coefficients
 * are recovered by sampling the transformer, independent of how Allmaps stores them.
 *
 * @param {Object} row a fitWarp result of type polynomial1, polynomial2 or polynomial3
 * @param {Object} o the same framing arguments wcsFor takes
 * @returns {{keywords: Object, note: string}|{keywords: null, reason: string}}
 */
export function sipFor(row, { height, law = 'azimuthalEquidistant', lawParams = {}, frame, epoch }) {
  const order = POLYNOMIAL_ORDERS[row?.type];
  if (!order) return { keywords: null, reason: `SIP describes a polynomial and ${row?.type} is not one` };
  if (!row.transformer) return { keywords: null, reason: 'the transformation is not fitted' };
  const code = CODES[law];
  if (!code) return { keywords: null, reason: `the standard has no projection for the ${law} law` };
  const fit = framing(law, lawParams);
  if (!fit) return { keywords: null, reason: `no framing for the ${law} law` };

  // A warp has no cx and cy, so ask the transformation for the reference pixel.
  const originPlane = [-fit.offset[0] / fit.scale[0], -fit.offset[1] / fit.scale[1]];
  const ref = safely(() => row.transformer.transformToResource(originPlane));
  if (!ref) return { keywords: null, reason: 'the transformation has no reference pixel' };

  // Sample the whole sheet in variables of order one to keep the matrix well conditioned.
  const span = Math.max(Math.hypot(ref[0], ref[1]), height) / 2 || 1;
  const terms = monomials(order);
  const rows = [];
  const px = [];
  const py = [];
  const step = 2 / (order + 2);
  for (let a = -1; a <= 1.0001; a += step) {
    for (let b = -1; b <= 1.0001; b += step) {
      const pixel = [ref[0] + a * span, ref[1] + b * span];
      const plane = safely(() => row.transformer.transformToGeo(pixel));
      if (!plane) continue;
      rows.push(terms.map(([i, j]) => Math.pow(a, i) * Math.pow(b, j)));
      px.push([fit.scale[0] * plane[0] + fit.offset[0]]);
      py.push([fit.scale[1] * plane[1] + fit.offset[1]]);
    }
  }
  if (rows.length < terms.length) return { keywords: null, reason: 'the transformation would not evaluate' };

  const qr = new QrDecomposition(new Matrix(rows));

  // Undo both changes of variable: span^d for total degree d, and a sign per power of the second
  // variable, which runs down the image while FITS rows run up. Without the sign even an affine
  // warp comes out hundreds of degrees off.
  const rescale = (k) => Math.pow(-1, terms[k][1]) / Math.pow(span, terms[k][0] + terms[k][1]);
  const cx = qr
    .solve(new Matrix(px))
    .to1DArray()
    .map((v, k) => v * rescale(k));
  const cy = qr
    .solve(new Matrix(py))
    .to1DArray()
    .map((v, k) => v * rescale(k));

  const at = (i, j) => terms.findIndex(([a, b]) => a === i && b === j);
  const cd = { CD1_1: cx[at(1, 0)], CD1_2: cx[at(0, 1)], CD2_1: cy[at(1, 0)], CD2_2: cy[at(0, 1)] };
  const det = cd.CD1_1 * cd.CD2_2 - cd.CD1_2 * cd.CD2_1;
  if (!Number.isFinite(det) || det === 0) return { keywords: null, reason: 'the linear part is singular' };
  const invCd = [cd.CD2_2 / det, -cd.CD1_2 / det, -cd.CD2_1 / det, cd.CD1_1 / det];

  // SIP nudges pixels before CD, so take terms of degree 2 and up back through the inverse of CD.
  const sip = {};
  for (let k = 0; k < terms.length; k++) {
    const [i, j] = terms[k];
    if (i + j < 2) continue;
    const a = invCd[0] * cx[k] + invCd[1] * cy[k];
    const b = invCd[2] * cx[k] + invCd[3] * cy[k];
    sip[`A_${i}_${j}`] = a;
    sip[`B_${i}_${j}`] = b;
  }

  const [lonKey, latKey] = frame === ECLIPTIC ? ['ELON', 'ELAT'] : ['RA--', 'DEC-'];
  const keywords = {
    WCSAXES: 2,
    // The -SIP suffix tells a reader that the distortion must be applied.
    CTYPE1: `${lonKey.padEnd(4, '-')}-${code}-SIP`,
    CTYPE2: `${latKey.padEnd(4, '-')}-${code}-SIP`,
    CUNIT1: 'deg',
    CUNIT2: 'deg',
    CRVAL1: fit.crval[0],
    CRVAL2: fit.crval[1],
    CRPIX1: ref[0] + 1,
    CRPIX2: height - ref[1],
    ...cd,
    ...fit.pv,
    A_ORDER: order,
    B_ORDER: order,
    ...sip,
    RADESYS: 'FK5',
    EQUINOX: epoch,
  };
  return { keywords, note: `${code} with a SIP distortion of order ${order}` };
}

const POLYNOMIAL_ORDERS = { polynomial1: 1, polynomial2: 2, polynomial3: 3 };

/** Every exponent pair of total degree at most `order`, in a fixed order. */
function monomials(order) {
  const out = [];
  for (let d = 0; d <= order; d++) for (let i = d; i >= 0; i--) out.push([i, d - i]);
  return out;
}

function safely(fn) {
  try {
    const out = fn();
    return Array.isArray(out) && out.every(Number.isFinite) ? out : null;
  } catch {
    return null;
  }
}
