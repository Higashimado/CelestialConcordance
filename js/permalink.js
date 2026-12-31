/**
 * permalink.js - what is on the map, written in the page's address and read back out of it.
 *
 * v is the middle and zoom: image pixels on the chart's own canvas, degrees of the plane on a sky
 * canvas, never right ascension and declination, which one more control point would move. canvas,
 * turn (degrees), sky and layers (a minus for one put out) sit beside it. Omit whatever the page
 * opens with anyway.
 */

import { UNITS_PER_DEGREE } from './projections.js';

const DEG = Math.PI / 180;

// The longest the address may lag, in milliseconds: browsers refuse a rewrite at every frame.
const WAIT_MS = 500;

/**
 * @typedef {Object} Place
 * @property {string|null} canvas
 * @property {number[]|null} v
 * @property {number} turn degrees
 * @property {string|null} sky
 * @property {string[]} layers
 */

/** @returns {Place} what an address asks for, with nothing decided about whether it can be had */
export function readPlace(search = location.search) {
  const p = new URLSearchParams(search);
  const v = (p.get('v') ?? '').split(',').map((s) => (s.trim() ? Number(s) : NaN));
  const turn = Number(p.get('turn'));
  return {
    canvas: p.get('canvas'),
    v: v.length === 3 && v.every(Number.isFinite) ? v : null,
    turn: Number.isFinite(turn) ? turn : 0,
    sky: p.get('sky'),
    layers: (p.get('layers') ?? '').split(',').filter(Boolean),
  };
}

/** The middle of a view and its zoom, as v gives them. */
export function whereabouts(view, canvas) {
  const [x, y] = view.getCenter();
  const at =
    canvas === 'chart' ? [x.toFixed(1), (-y).toFixed(1)] : [x, y].map((c) => (c / UNITS_PER_DEGREE).toFixed(3));
  return [...at, view.getZoom().toFixed(2)].map(Number).join(',');
}

/**
 * The parts of an address that say how a view stands.
 *
 * @param {Object} view
 * @param {string} canvas
 * @param {string} framed what whereabouts gave when the page itself had framed the canvas
 * @returns {Object<string, string|undefined>}
 */
export function placeOf(view, canvas, framed) {
  const turn = (Math.round(((((view.getRotation() / DEG) % 360) + 360) % 360) * 10) / 10) % 360;
  const v = whereabouts(view, canvas);
  return {
    canvas: canvas === 'chart' ? undefined : canvas,
    // Turned about its middle a framed map no longer fits as it would if it were framed again.
    v: v === framed && !turn ? undefined : v,
    turn: turn ? String(turn) : undefined,
  };
}

/** Stand a view where an address asks. The view holds it to its own limits. */
export function goTo(view, canvas, { v, turn }) {
  if (turn) view.setRotation(turn * DEG);
  if (!v) return;
  const [x, y, zoom] = v;
  view.setZoom(zoom);
  view.setCenter(canvas === 'chart' ? [x, -y] : [x * UNITS_PER_DEGREE, y * UNITS_PER_DEGREE]);
}

/**
 * Keep the address of the page in step with what is on it.
 *
 * @param {function(): string} search what the query should be, asked when it is about to be written
 * @returns {function(): void} to be called whenever anything it speaks of has changed
 */
export function keepAddress(search) {
  let timer = null;
  return () => {
    // Never put off by a later change, or a running year would never be written.
    timer ??= setTimeout(() => {
      timer = null;
      const query = search();
      const next = location.pathname + (query === '?' ? '' : query) + location.hash;
      if (next !== location.pathname + location.search + location.hash) history.replaceState(null, '', next);
    }, WAIT_MS);
  };
}
