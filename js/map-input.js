/** map-input.js - the map's interaction set, and why it is not the library default. */

import { defaultInteractions } from '../vendor/js/cc-vendor.js';

/**
 * The default interactions with `onFocusOnly` off. The map container has tabindex="0", so the
 * default would ignore the first wheel or drag until it is focused. Keys still require focus.
 */
export function pointerFirstInteractions(options = {}) {
  return defaultInteractions({ ...options, onFocusOnly: false });
}
