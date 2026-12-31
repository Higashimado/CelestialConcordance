/** magnitude.js - how bright a star looks: radius, opacity and tint. */

// The faintest magnitude the layer draws; the whole brightness ladder is measured from it.
const MAG_FAINT = 6.5;

// Below R_MIN a disc aliases: the radius locks there and the opacity drops by the area lost.
const R_MIN = 0.85;
const R_MAX = 5.4;
const A_CORE = 0.44;

// Keeps the faintest stars from vanishing once the area ratio is applied.
const ALPHA_MIN = 0.18;

const ZOOM_REF = 3;
const ZOOM_BASE = 1.13;
const ZOOM_MAX = 3.4;

// The shorter side of a window that shows discs at their full size, in pixels, and the least of
// that size any window shows them at.
const PICTURE_REF = 700;
const PICTURE_MIN = 0.6;

/**
 * A brightness index rising with how much brighter a star is than the faint limit. Keep the clamp
 * at zero: squaring a negative index would draw the faintest stars brightest.
 */
export function brightnessIndex(mag) {
  return Math.max(0, A_CORE * (MAG_FAINT - mag));
}

/**
 * Ideal and drawn radius for a magnitude, with the opacity correction the floor forces.
 * @param {number} mag apparent magnitude
 * @param {number} [zoomScale] multiplier from the current zoom, see zoomScale()
 * @param {number} [growth] how much heavier marks are drawn on an enlarged chart
 * @returns {{r: number, alpha: number}} radius in CSS pixels, opacity in [0, 1]
 */
export function glyphSize(mag, zoomScale = 1, growth = 1) {
  const b = brightnessIndex(mag);
  const ideal = Math.min(R_MAX, (0.55 + b * b * 0.42) * zoomScale) * growth;
  if (ideal >= R_MIN) return { r: ideal, alpha: 1 };
  const areaRatio = (ideal * ideal) / (R_MIN * R_MIN);
  return { r: R_MIN, alpha: Math.max(ALPHA_MIN, areaRatio) };
}

/**
 * Discs grow with zoom far more slowly than the map, and shrink with a small window.
 *
 * @param {number} zoom
 * @param {number[]} size the window's width and height in pixels
 * @param {number} [growth] how much heavier marks are drawn on an enlarged chart, taking over
 *        from the zoom past the opening size
 * @returns {number}
 */
export function zoomScale(zoom, [width, height], growth = 1) {
  const picture = Math.max(PICTURE_MIN, Math.min(1, Math.min(width, height) / PICTURE_REF));
  return picture * Math.min(ZOOM_MAX, Math.pow(ZOOM_BASE, zoom - 2 * Math.log2(growth) - ZOOM_REF));
}

// ---- Colour ----

// Anchors across the colour index, the blue end held close to white so that a blue star does not
// sink into the cold grey chart. Interpolate in OKLab, or the middle goes muddy.
const BV_ANCHORS = [
  [-0.35, [0.8, 0.88, 1.0]],
  [-0.15, [0.88, 0.93, 1.0]],
  [0.0, [0.94, 0.96, 0.99]],
  [0.3, [0.98, 0.97, 0.93]],
  [0.6, [0.98, 0.92, 0.79]],
  [1.0, [0.95, 0.8, 0.57]],
  [1.5, [0.91, 0.65, 0.44]],
  [2.0, [0.88, 0.52, 0.36]],
];

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c) {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

function rgbToOklab([r, g, b]) {
  const R = srgbToLinear(r);
  const G = srgbToLinear(g);
  const B = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToRgb([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

const OKLAB_ANCHORS = BV_ANCHORS.map(([bv, rgb]) => [bv, rgbToOklab(rgb)]);

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function hex(rgb) {
  return (
    '#' +
    rgb
      .map((c) =>
        Math.round(clamp01(c) * 255)
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  );
}

/**
 * Star colour for a colour index.
 *
 * @param {number|null} ci B-V; null, for no photometry, takes the middle of the ramp
 * @param {string|null} [ink] one colour for every star, for comparison with a monochrome chart
 * @returns {string} a hex colour
 */
export function starColor(ci, ink = null) {
  if (ink) return ink;
  const bv = ci == null ? 0.55 : Math.max(BV_ANCHORS[0][0], Math.min(BV_ANCHORS.at(-1)[0], ci));
  let i = 0;
  while (i < OKLAB_ANCHORS.length - 2 && bv > OKLAB_ANCHORS[i + 1][0]) i++;
  const [bv0, c0] = OKLAB_ANCHORS[i];
  const [bv1, c1] = OKLAB_ANCHORS[i + 1];
  const t = bv1 === bv0 ? 0 : (bv - bv0) / (bv1 - bv0);
  const lab = [lerp(c0[0], c1[0], t), lerp(c0[1], c1[1], t), lerp(c0[2], c1[2], t)];
  return hex(oklabToRgb(lab));
}

/** The magnitude at which stars stop being drawn at a given zoom, for the status line. */
export function magCutoff(zoom) {
  if (zoom <= 1) return 4.5;
  if (zoom <= 2) return 5.5;
  return MAG_FAINT;
}

export { MAG_FAINT };
