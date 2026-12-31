/** residual-scale.js - how much a residual arrow may be exaggerated at a given zoom. */

import { t } from '../../js/i18n.js';

// Default reference resolution in image pixels per screen pixel: the Suzhou rubbing's opening
// view. Pass the chart's own opening resolution for any other image.
export const TAPER_REFERENCE = 20;

/**
 * The exaggeration in force, tapered with view resolution so an arrow keeps one apparent length
 * and is not stretched at full resolution.
 *
 * @param {number} base the factor asked for, at the reference resolution
 * @param {number} resolution image pixels per screen pixel, from the view
 * @param {number} [reference] the resolution this chart opens at
 * @returns {number} at least 1, never more than base
 */
export function residualScale(base, resolution, reference = TAPER_REFERENCE) {
  const asked = Number.isFinite(base) ? base : 1;
  if (!(asked > 1)) return 1;
  if (!Number.isFinite(resolution) || resolution <= 0) return asked;
  const at = Number.isFinite(reference) && reference > 0 ? reference : TAPER_REFERENCE;
  return Math.max(1, Math.min(asked, (asked * resolution) / at));
}

/** The factor as printed: 1× once it is about 1. */
export function residualScaleLabel(scale) {
  return scale <= 1.05 ? '1×' : `${scale.toFixed(1)}×`;
}
