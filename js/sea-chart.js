/** sea-chart.js - the sea the charts are laid on: Pacific islands and tracks, as if engraved. */

import { insideOutline } from './chart-mask.js';
import { ATOLLS, ISLANDS, SHORES, TRACKS } from './sea-islands.js';

// The page is a window on at least this much of the Pacific, in degrees about its middle. No
// mainland may fall inside it, whatever the shape of the page.
const SEA = { lon: 192, lat: 0, wide: 78, high: 50 };

const DEG = Math.PI / 180;
const KM_PER_DEG = 111.2;

// Pixels between two readings of the distance to the shore.
const CELL = 2;

// The lines that follow a shore out to sea: how far off, in pixels, and how strong.
const WATER = [
  [2.4, 0.5],
  [5, 0.36],
  [8.2, 0.26],
  [12.2, 0.17],
  [17.2, 0.1],
];
const REACH = 20;

// An islet is drawn no smaller than this from its middle, in pixels, or it would not be there.
const LEAST = 1.1;

const SHORE = { strength: 0.85, land: 0.16 };
const REEF = { strength: 0.75, dash: [1.4, 1.5] };
const TRACK = 0.42;
const RHUMB = { points: 32, quarters: 0.2, others: 0.1 };

// The compass south-east of Hawaii: place, radius in degrees of the equator, and the strength of
// its lines and inked halves.
const ROSE = { at: [217.4, 6], radius: 2.2, lines: 0.62, ink: 0.4 };

// ---- Where Things Fall ----

const mercator = (lat) => Math.asinh(Math.tan(lat * DEG)) / DEG;

/**
 * How the sea falls on a page: a Mercator chart that always covers it.
 *
 * @param {number} w
 * @param {number} h
 * @param {number[]} [page] the page it is drawn to the scale of, when w and h are more than that
 *        page because it is going to be turned
 * @returns {{scale: number, place: function(number[]): number[], at: function(number[]): number[]}}
 *          pixels to a degree at the equator, a place to its pixel, and a pixel to its place
 */
export function seaOf(w, h, page = [w, h]) {
  const scale = Math.max(page[0] / SEA.wide, page[1] / SEA.high);
  const middle = mercator(SEA.lat);
  return {
    scale,
    place: ([lon, lat]) => [w / 2 + (lon - SEA.lon) * scale, h / 2 - (mercator(lat) - middle) * scale],
    at: ([x, y]) => [SEA.lon + (x - w / 2) / scale, Math.atan(Math.sinh((middle + (h / 2 - y) / scale) * DEG)) / DEG],
  };
}

/** A number from 0 to 1 that belongs to a whole-numbered place, the same on every machine. */
function chance(i, j) {
  let t = Math.imul(i + 1, 374761393) ^ Math.imul(j + 1, 668265263);
  t = Math.imul(t ^ (t >>> 13), 1103515245);
  return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
}

/** An outline with its long sides broken up as a shore is, none longer than two pixels. */
function roughen(outline, seed) {
  let ring = outline;
  for (let pass = 0; pass < 6; pass++) {
    const next = [];
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length];
      next.push([ax, ay]);
      if (Math.hypot(bx - ax, by - ay) < 2) return;
      const off = (chance(seed * 97 + i, pass) - 0.5) * 0.34;
      next.push([(ax + bx) / 2 + (by - ay) * off, (ay + by) / 2 - (bx - ax) * off]);
    });
    if (next.length === ring.length) break;
    ring = next;
  }
  return ring;
}

/** The outline of an island known by its length, its breadth and how it lies. */
function oval([lon, lat, length, breadth, bearing], sea, seed, wander) {
  const [x, y] = sea.place([lon, lat]);
  const perKm = sea.scale / KM_PER_DEG / Math.cos(lat * DEG) / 2;
  const [long, short] = [Math.max(LEAST, length * perKm), Math.max(LEAST, breadth * perKm)];
  const [s, c] = [Math.sin(bearing * DEG), Math.cos(bearing * DEG)];
  return Array.from({ length: 12 }, (_, k) => {
    const a = (k / 12) * 2 * Math.PI;
    const r = 1 + (chance(seed, k + 40) - 0.5) * wander;
    const [u, v] = [long * r * Math.cos(a), short * r * Math.sin(a)];
    return [x + u * s + v * c, y - u * c + v * s];
  });
}

/**
 * Every shore on a page, in pixels.
 *
 * @param {number} w
 * @param {number} h
 * @param {number[]} [page] as seaOf takes it
 * @returns {{land: number[][][], reefs: number[][][]}} closed outlines
 */
export function shoresOf(w, h, page) {
  const sea = seaOf(w, h, page);
  const near = (ring) => ring.some(([x, y]) => x > -REACH && x < w + REACH && y > -REACH && y < h + REACH);
  const land = [
    ...SHORES.map((shore, i) => roughen(shore.map(sea.place), i)),
    ...ISLANDS.map((island, i) => roughen(oval(island, sea, i + 100, 0.42), i + 100)),
  ];
  const reefs = ATOLLS.map((atoll, i) => roughen(oval(atoll, sea, i + 400, 0.24), i + 400));
  return { land: land.filter(near), reefs: reefs.filter(near) };
}

// ---- The Lines In The Water ----

/**
 * How far each place on a page is from the nearest shore, negative inside one, so that close
 * islands share their outer lines.
 *
 * @param {number[][][]} rings closed outlines with no side longer than a pixel or two
 * @param {number} w
 * @param {number} h
 * @returns {Float32Array[]} rows of readings CELL apart, none more than REACH
 */
export function offshore(rings, w, h) {
  const [cols, count] = [Math.ceil(w / CELL) + 1, Math.ceil(h / CELL) + 1];
  const rows = Array.from({ length: count }, () => new Float32Array(cols).fill(REACH ** 2));
  const span = (v, by, most) => [
    Math.max(0, Math.ceil((v - by) / CELL)),
    Math.min(most - 1, Math.floor((v + by) / CELL)),
  ];
  for (const ring of rings) {
    for (const [x, y] of ring) {
      const [i0, i1] = span(x, REACH, cols);
      const [j0, j1] = span(y, REACH, count);
      for (let j = j0; j <= j1; j++) {
        const row = rows[j];
        const down = (j * CELL - y) ** 2;
        for (let i = i0; i <= i1; i++) {
          const away = (i * CELL - x) ** 2 + down;
          if (away < row[i]) row[i] = away;
        }
      }
    }
  }
  for (const row of rows) for (let i = 0; i < cols; i++) row[i] = Math.sqrt(row[i]);
  for (const ring of rings) {
    const [xs, ys] = [ring.map(([x]) => x), ring.map(([, y]) => y)];
    const [i0, i1] = span((Math.min(...xs) + Math.max(...xs)) / 2, (Math.max(...xs) - Math.min(...xs)) / 2, cols);
    const [j0, j1] = span((Math.min(...ys) + Math.max(...ys)) / 2, (Math.max(...ys) - Math.min(...ys)) / 2, count);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        if (rows[j][i] > 0 && insideOutline(ring, [i * CELL, j * CELL])) rows[j][i] *= -1;
      }
    }
  }
  return rows;
}

/**
 * Where a field passes a level, as short segments, by marching squares.
 *
 * @param {ArrayLike<number>[]} rows readings of the field, a cell apart
 * @param {number} level
 * @param {number} [cell] pixels
 * @returns {number[][]} x and y of one end, then of the other
 */
export function contour(rows, level, cell = CELL) {
  const out = [];
  const between = (a, b) => (level - a) / (b - a);
  for (let j = 0; j + 1 < rows.length; j++) {
    const [upper, lower] = [rows[j], rows[j + 1]];
    for (let i = 0; i + 1 < upper.length; i++) {
      const a = upper[i];
      const b = upper[i + 1];
      const c = lower[i + 1];
      const d = lower[i];

      // Nearly every cell is open water, and is passed over before anything is made for it.
      const above = a > level;
      if (above === b > level && above === c > level && above === d > level) continue;
      const cuts = [];
      if (a > level !== b > level) cuts.push([i + between(a, b), j]);
      if (b > level !== c > level) cuts.push([i + 1, j + between(b, c)]);
      if (d > level !== c > level) cuts.push([i + between(d, c), j + 1]);
      if (a > level !== d > level) cuts.push([i, j + between(a, d)]);
      for (let k = 0; k + 1 < cuts.length; k += 2) out.push([...cuts[k], ...cuts[k + 1]].map((v) => v * cell));
    }
  }
  return out;
}

// ---- Tracks ----

/** The shortest way between two places on the sphere, as places along it. */
export function greatCircle(from, to, steps = 90) {
  const vector = ([lon, lat]) => [
    Math.cos(lat * DEG) * Math.cos(lon * DEG),
    Math.cos(lat * DEG) * Math.sin(lon * DEG),
    Math.sin(lat * DEG),
  ];
  const [a, b] = [vector(from), vector(to)];
  const whole = Math.acos(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);
  return Array.from({ length: steps + 1 }, (_, k) => {
    const [p, q] = [Math.sin((1 - k / steps) * whole), Math.sin((k / steps) * whole)];
    const [x, y, z] = a.map((v, i) => p * v + q * b[i]);
    return [(Math.atan2(y, x) / DEG + 360) % 360, Math.atan2(z, Math.hypot(x, y)) / DEG];
  });
}

// ---- Drawing ----

/**
 * Draw the sea over a page. Draw no parallels or meridians: the scale on the page's edge reads
 * the sky, and a line of the earth meeting it would be taken for one of the sky's.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} w
 * @param {number} h
 * @param {{ink: string, page: number[]}} o page is as seaOf takes it
 */
export function drawSea(ctx, w, h, { ink, page }) {
  const sea = seaOf(w, h, page);
  const { land, reefs } = shoresOf(w, h, page);
  const rose = sea.place(ROSE.at);
  const radius = ROSE.radius * sea.scale;
  const rings = [...land, ...reefs];
  const outline = (shores) => {
    const path = new Path2D();
    for (const ring of shores) {
      ring.forEach((at, k) => (k ? path.lineTo(...at) : path.moveTo(...at)));
      path.closePath();
    }
    return path;
  };

  ctx.save();
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 0.8;

  const far = 2 * Math.hypot(w, h);
  for (let k = 0; k < RHUMB.points; k++) {
    const a = (k / RHUMB.points) * 2 * Math.PI;
    ctx.globalAlpha = k % 4 ? RHUMB.others : RHUMB.quarters;
    ctx.beginPath();
    ctx.moveTo(...rose);
    ctx.lineTo(rose[0] + far * Math.cos(a), rose[1] + far * Math.sin(a));
    ctx.stroke();
  }

  ctx.globalAlpha = TRACK;
  ctx.beginPath();
  for (const [from, to] of TRACKS) {
    greatCircle(from, to).forEach((at, k) => (k ? ctx.lineTo(...sea.place(at)) : ctx.moveTo(...sea.place(at))));
  }
  ctx.stroke();

  // The water close to a shore is kept clear of the other lines, or they cross the shore's own.
  const all = outline(rings);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-out';
  ctx.lineWidth = 2 * WATER.at(-1)[0];
  ctx.stroke(all);
  ctx.fill(all);
  ctx.beginPath();
  ctx.arc(...rose, radius, 0, 2 * Math.PI);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineWidth = 0.8;

  const rows = offshore(rings, w, h);
  for (const [level, strength] of WATER) {
    ctx.globalAlpha = strength;
    ctx.beginPath();
    for (const [x0, y0, x1, y1] of contour(rows, level)) {
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
    }
    ctx.stroke();
  }

  const ground = outline(land);
  ctx.globalAlpha = SHORE.land;
  ctx.fill(ground);
  ctx.globalAlpha = SHORE.strength;
  ctx.stroke(ground);

  ctx.globalAlpha = REEF.strength;
  ctx.setLineDash(REEF.dash);
  ctx.stroke(outline(reefs));
  ctx.setLineDash([]);

  drawRose(ctx, rose, radius);
  ctx.restore();
}

/** A compass of eight points in the ink in hand, north a little longer than the rest. */
function drawRose(ctx, [x, y], radius) {
  const at = (r, eighths) => {
    const a = (eighths / 4) * Math.PI;
    return [x + r * radius * Math.sin(a), y - r * radius * Math.cos(a)];
  };
  ctx.globalAlpha = ROSE.lines;
  ctx.beginPath();
  for (const r of [1, 0.86]) {
    ctx.moveTo(x + r * radius, y);
    ctx.arc(x, y, r * radius, 0, 2 * Math.PI);
  }
  for (let k = 0; k < 8; k += 0.25) {
    ctx.moveTo(...at(k % 1 ? 0.92 : 0.86, k));
    ctx.lineTo(...at(1, k));
  }
  ctx.stroke();

  // Each point is a blade with one half inked, the four quarters over the four between them.
  for (const k of [1, 3, 5, 7, 0, 2, 4, 6]) {
    const tip = at(k === 0 ? 0.86 : k % 2 ? 0.5 : 0.74, k);
    const waist = k % 2 ? 0.13 : 0.17;
    for (const side of [-0.5, 0.5]) {
      const blade = new Path2D();
      for (const point of [[x, y], at(waist, k + side), tip]) blade.lineTo(...point);
      blade.closePath();
      ctx.globalAlpha = ROSE.ink;
      if (side > 0) ctx.fill(blade);
      ctx.globalAlpha = ROSE.lines;
      ctx.stroke(blade);
    }
  }
}
