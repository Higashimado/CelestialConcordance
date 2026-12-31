/** tokens.js - the stylesheet's own colours and type, for the canvases CSS cannot reach. */

/**
 * Read a resolved token.
 *
 * @param {string} name a custom property
 * @param {Element} [scope] defaults to #map, which takes darker inks over a pale photograph
 */
export function token(name, scope = document.getElementById('map') ?? document.body) {
  return getComputedStyle(scope).getPropertyValue(name).trim();
}

/**
 * A canvas font string built from the page's tokens. --fs-micro is only for digits and Latin;
 * anything that can receive Chinese takes --fs-note or larger.
 *
 * @param {string} sizeToken a --fs-* custom property name
 * @param {string} fallback the size to use before the stylesheet has resolved
 */
export function canvasFont(sizeToken, fallback) {
  const style = getComputedStyle(document.body);
  const size = style.getPropertyValue(sizeToken).trim() || fallback;
  const family = style.getPropertyValue('--font-text').trim() || 'serif';
  return `${size} ${family}`;
}
