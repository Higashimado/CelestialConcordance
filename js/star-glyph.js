/** star-glyph.js - one star with room to be seen: a bright middle, its colour and a glow. */

// Under this radius, in pixels, a star is a plain disc, and by the second it has its whole glow.
const PLAIN = 1.6;
const FULL = 4.5;

// How far the glow reaches, in radii of the disc.
const GLOW = 2.7;

// Brighter stars get more and longer rays. Each row holds down to its magnitude; reach is in radii
// of the disc.
const RAYS = [
  { mag: 0.7, count: 8, reach: 3.5 },
  { mag: 1.6, count: 6, reach: 3.1 },
  { mag: 2.3, count: 4, reach: 2.8 },
];

// The least radius rays can be told apart at.
const RAYED_FROM = 3.4;

// How many ways the rays of one kind of star are turned, so that neighbours do not look stamped.
const TURNS = 11;

// Radii are drawn to the nearest step, or a pinch would need a new picture at every frame.
const STEP = 0.2;
const KEPT = 600;

const pictures = new Map();

/** Whether a star of this radius has room for anything but a disc. */
export const glows = (radius) => radius > PLAIN;

/** The rays a star of this magnitude and radius is drawn with, or nothing. */
export const raysOf = (mag, radius) => (radius < RAYED_FROM ? undefined : RAYS.find((row) => mag <= row.mag));

/** A colour as #rrggbb, at an opacity. */
const at = (colour, alpha) =>
  colour +
  Math.round(255 * Math.max(0, Math.min(1, alpha)))
    .toString(16)
    .padStart(2, '0');

/**
 * The picture of a star, to be laid down with its middle on the star. Painted once and cached.
 *
 * @param {Object} o
 * @param {number} o.radius of the disc, in pixels
 * @param {number} o.mag
 * @param {string} o.colour as #rrggbb
 * @param {string} o.rim the ground's colour, which parts the star from the engraving under it
 * @param {number} o.dpr
 * @param {number} [o.star] any number that stays with the star and settles how its rays lie
 * @returns {{image: HTMLCanvasElement, reach: number}} reach is half its width, in pixels
 */
export function starPicture({ radius, mag, colour, rim, dpr, star = 0 }) {
  const r = Math.round(radius / STEP) * STEP;
  const rays = raysOf(mag, radius);
  const turn = rays ? star % TURNS : 0;
  const key = [r.toFixed(1), rays?.count, turn, colour, rim, dpr].join(' ');
  const known = pictures.get(key);
  if (known) return known;

  const reach = Math.ceil(r * (rays?.reach ?? GLOW)) + 1;
  const image = document.createElement('canvas');
  image.width = image.height = Math.ceil(2 * reach * dpr);
  const ctx = image.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.translate(reach, reach);
  paint(ctx, { r, colour, rim, rays, turn });

  if (pictures.size >= KEPT) pictures.clear();
  const picture = { image, reach };
  pictures.set(key, picture);
  return picture;
}

function paint(ctx, { r, colour, rim, rays, turn }) {
  const strength = Math.min(1, (r - PLAIN) / (FULL - PLAIN));
  const round = (to, stops) => {
    const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, to);
    for (const [where, shade] of stops) fill.addColorStop(where, shade);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(0, 0, to, 0, 2 * Math.PI);
    ctx.fill();
  };

  // Darken the engraving round the star first, or a pale stroke under it swallows the glow.
  round(r * 2.1, [
    [0, at(rim, 0.9)],
    [0.5, at(rim, 0.8)],
    [1, at(rim, 0)],
  ]);
  round(r * GLOW, [
    [0, at(colour, 0.55 * strength)],
    [0.38, at(colour, 0.34 * strength)],
    [0.65, at(colour, 0.1 * strength)],
    [1, at(colour, 0)],
  ]);

  if (rays) {
    const { count, reach } = rays;
    const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, r * reach);
    fill.addColorStop(0.2, at(colour, 0.8));
    fill.addColorStop(0.6, at(colour, 0.28));
    fill.addColorStop(1, at(colour, 0));
    ctx.fillStyle = fill;
    ctx.beginPath();
    const step = (2 * Math.PI) / count;
    const first = ((turn + 0.5) / TURNS) * step;
    for (let k = 0; k < count; k++) {
      // No two of a star's rays are quite of a length, and of eight every other one is short.
      const uneven = 1 - 0.28 * (((k * 7 + turn * 3) % 5) / 4);
      const long = r * reach * uneven * (count === 8 && k % 2 ? 0.66 : 1);
      const a = first + k * step;
      ctx.lineTo(long * Math.cos(a), long * Math.sin(a));
      ctx.lineTo(r * 0.42 * Math.cos(a + step / 2), r * 0.42 * Math.sin(a + step / 2));
    }
    ctx.closePath();
    ctx.fill();
  }

  round(r, [
    [0, '#ffffff'],
    [0.36, '#ffffff'],
    [0.72, colour],
    [0.86, at(colour, 0.85)],
    [1, at(colour, 0)],
  ]);
}
