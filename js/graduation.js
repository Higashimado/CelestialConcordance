/** graduation.js - the dial round a round chart and the scale along the edge of the page. */

import { DIAL, NARROW, neatRoom } from './desk.js';
import { hourLabel, lonLabel, decLabel } from './graticule.js';
import { ECLIPTIC, toFrame } from './sky-frame.js';
import { canvasFont, token } from './tokens.js';

// Pixels between two readings of the sky along an edge.
const PITCH = 12;

// Labels are no closer than the first, in pixels, and on average no closer than the second.
const LABEL_GAP = 40;
const LABEL_ROOM = 54;

// Degrees. Each step divides into the next by whole minor intervals.
const LON_STEPS = [1, 5, 15, 30, 90];
const HOUR_STEPS = [15, 30, 90];
const LAT_STEPS = [1, 5, 10, 30];
const MINOR = { 1: 0.5, 5: 1, 10: 2, 15: 5, 30: 10, 90: 30 };

// The scale along the page's edge, in pixels inwards: its outer rule, the reach of its bars and
// the end of a short division.
const SCALE = { rule: 4, bars: 8, minor: 11 };
const SCALE_NARROW = { rule: 2, bars: 5, minor: 7 };

// The least of a side that has to have sky beside it for the side to be marked off.
const LEAST = 0.2;

// Between two names on the ring, in pixels.
const NAME_GAP = 3;

const DEG = Math.PI / 180;

// A lodge can be named in Chinese and a figure never is, so each has the floor of its script.
const nameFont = () => canvasFont('--fs-note', '12px');
const figureFont = () => canvasFont('--fs-micro', '11px');

const wrap180 = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

/**
 * Where a coordinate read at even intervals along an edge passes each multiple of a step.
 *
 * @param {(number|null)[]} values degrees, null where the edge is off the sky
 * @param {number} step degrees
 * @param {boolean} turns whether the coordinate comes round again at 360
 * @returns {{at: number, value: number}[]} at counts intervals from the first reading
 */
export function crossings(values, step, turns) {
  const out = [];
  for (let i = 1; i < values.length; i++) {
    const a = values[i - 1];
    if (a === null || values[i] === null) continue;
    const by = turns ? wrap180(values[i] - a) : values[i] - a;

    // A jump this large is the pole passing between two readings.
    if (by === 0 || Math.abs(by) > 60) continue;

    // Through the turn only when it is crossed: the round trip would lose an exact multiple.
    const b = Math.abs(values[i] - a) <= 180 ? values[i] : a + by;
    const first = Math.floor(Math.min(a, b) / step) + 1;
    const last = Math.floor(Math.max(a, b) / step);
    const here = [];
    for (let k = first; k <= last; k++) {
      const value = k * step;
      here.push({ at: i - 1 + (value - a) / by, value: turns ? ((value % 360) + 360) % 360 : value });
    }
    out.push(...(by > 0 ? here : here.reverse()));
  }
  return out;
}

/**
 * Longitude and latitude of a map coordinate, in the frame the chart is graduated in.
 *
 * @param {Object} o
 * @param {function(number, number): (number[]|null)} o.toSky map coordinate to equatorial
 * @param {function(number[]): boolean} o.inside whether a coordinate is on the chart
 * @param {string} o.frame
 * @param {number} o.year
 * @returns {function(number[]): (number[]|null)}
 */
export function graduationOf({ toSky, inside, frame, year }) {
  return (at) => {
    const sky = inside(at) ? toSky(at[0], at[1]) : null;
    return sky && frame === ECLIPTIC ? toFrame(sky[0], sky[1], year, ECLIPTIC) : sky;
  };
}

/**
 * The longitude of any place on the plane of a round chart, on the chart or past its edge. Its
 * meridians are straight lines through one point; past the edge there is no latitude.
 *
 * @param {number[]} apex where the meridians meet, in map coordinates
 * @param {number[][]} spokes where the twenty-four hours run to
 * @returns {function(number[]): number} degrees
 */
export function azimuthOf(apex, spokes) {
  const angle = ([x, y]) => Math.atan2(y - apex[1], x - apex[0]) / DEG;
  const zero = angle(spokes[0]);
  const turn = Math.sign(wrap180(angle(spokes[6]) - zero));
  return (at) => (((turn * (angle(at) - zero)) % 360) + 360) % 360;
}

/**
 * The bars of a scale: every other division, chosen by its value so that a bar stays inked while
 * the chart is moved.
 *
 * @param {{at: number, value: number}[]} marks in order along the side
 * @param {number} step degrees between two marks
 * @returns {number[][]} from and to, as counts of intervals along the side
 */
export function barsOf(marks, step) {
  const out = [];
  for (let i = 1; i < marks.length; i++) {
    const [a, b] = [marks[i - 1], marks[i]];
    const by = wrap180(b.value - a.value);

    // A gap wider than a step is a stretch of the side that has no sky on it.
    if (Math.abs(Math.abs(by) - step) > step / 2) continue;
    const lower = Math.round((by > 0 ? a.value : b.value) / step);
    if (Math.abs(lower % 2) === 0) out.push([a.at, b.at]);
  }
  return out;
}

/** The finest step whose crossings leave room for their labels. */
export function stepFor(values, steps, pitch, turns) {
  const lengthPx = (values.length - 1) * pitch;
  const roomy = (step) => {
    const marks = crossings(values, step, turns);
    const tight = marks.some((mark, i) => i && (mark.at - marks[i - 1].at) * pitch < LABEL_GAP);
    return !tight && marks.length * LABEL_ROOM <= lengthPx;
  };
  return steps.find(roomy) ?? steps.at(-1);
}

/**
 * The lodges as spans of right ascension, each from its own determinative star to the next one.
 *
 * @param {{lon: number, name: string}[]} lodges in any order
 * @returns {{from: number, width: number, name: string}[]} degrees
 */
export function lodgeSpans(lodges) {
  const sorted = [...lodges].sort((a, b) => a.lon - b.lon);
  return sorted.map(({ lon, name }, i) => {
    const next = sorted[(i + 1) % sorted.length].lon;
    return { from: lon, width: (((next - lon) % 360) + 360) % 360, name };
  });
}

/**
 * Where to write a name for each span: at its middle, or as near it as keeps names from
 * overlapping, since some lodges are a degree wide.
 *
 * @param {{from: number, width: number}[]} spans in order round the circle
 * @param {number[]} rooms how many degrees each name takes up
 * @returns {number[]} degrees, one to a span
 */
export function nameAngles(spans, rooms) {
  const at = spans.map(({ from, width }) => from + width / 2);
  for (let pass = 0; pass < 12; pass++) {
    for (let i = 0; i < at.length; i++) {
      const next = (i + 1) % at.length;
      const short = (rooms[i] + rooms[next]) / 2 - ((((at[next] - at[i]) % 360) + 360) % 360);
      if (short <= 0) continue;
      at[i] -= short / 2;
      at[next] += short / 2;
    }
  }
  return at;
}

/**
 * @typedef {Object} Dial
 * @property {number[]} at the middle of the chart, in pixels
 * @property {number} radius of the chart, in pixels
 * @property {number} zero the direction longitude zero runs in, in radians of the screen
 * @property {number} turn 1 where longitude runs clockwise on the screen and -1 where it does not
 * @property {{lon: number, name: string}[]|null} lodges
 */
export class Graduation {
  /**
   * @param {Object} o
   * @param {Object} o.map
   * @param {HTMLElement} o.host the map field
   * @param {function(): (function(number[]): (number[]|null))} o.reader how the canvas on show
   *        turns a map coordinate into longitude and latitude, null off the chart
   * @param {function(): (Dial|null)} o.dial the round chart on show, or null when it is not round
   * @param {function(): (number[]|null)} o.paper what a chart that is no disc covers while it lies
   *        square on the page, as left, top, right and bottom in pixels
   * @param {boolean} o.hours whether longitude is right ascension, which is written in hours
   */
  constructor(o) {
    Object.assign(this, o);
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'graduation';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.ctx = this.canvas.getContext('2d');
    this.host.append(this.canvas);
    this.map.on('postrender', () => this.draw());
    new ResizeObserver(() => this.draw()).observe(this.host);
  }

  draw() {
    const { ctx, canvas } = this;
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const size = this.map.getSize();
    if (!size || size[0] !== w || size[1] !== h) return;

    this.ink = {
      line: token('--hair', canvas),
      strong: token('--accent', canvas),
      text: token('--ink-note', canvas),
      name: token('--accent-ink', canvas),
      ground: token('--ground-2', canvas),
      bar: token('--accent', canvas),
    };
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    const dial = this.dial();
    if (dial) this._dial(dial, w <= NARROW);

    this.read = this.reader();
    this._scale(w, h);
  }

  /** The ring round a round chart: its hours stand still and the lodges move with the year. */
  _dial({ at, radius, zero, turn, lodges }, narrow) {
    const { ctx, ink } = this;
    const band = lodges && !narrow ? DIAL.band : 0;
    const inner = radius + DIAL.gap;
    const outer = inner + band;
    const angle = (lon) => zero + turn * lon * DEG;
    const spoke = (lon, from, to) => {
      const [c, s] = [Math.cos(angle(lon)), Math.sin(angle(lon))];
      ctx.moveTo(at[0] + c * from, at[1] + s * from);
      ctx.lineTo(at[0] + c * to, at[1] + s * to);
    };

    const circle = (r) => {
      ctx.moveTo(at[0] + r, at[1]);
      ctx.arc(at[0], at[1], r, 0, 2 * Math.PI);
    };

    ctx.lineWidth = 1;
    ctx.strokeStyle = ink.line;
    ctx.beginPath();
    if (band) circle(inner);
    circle(outer);
    for (let lon = 0; lon < 360; lon += 5) if (lon % 15) spoke(lon, outer, outer + DIAL.minor);
    ctx.stroke();

    ctx.strokeStyle = ink.strong;
    ctx.beginPath();
    for (let lon = 0; lon < 360; lon += 15) spoke(lon, outer, outer + DIAL.major);
    const spans = band ? lodgeSpans(lodges) : [];
    for (const { from } of spans) spoke(from, inner, outer);
    ctx.stroke();

    ctx.font = nameFont();
    ctx.fillStyle = ink.name;
    const written = nameAngles(
      spans,
      spans.map(({ name }) => (ctx.measureText(name).width + NAME_GAP) / ((inner + band / 2) * DEG))
    );
    spans.forEach(({ name }, i) => this._around(name, at, inner + band / 2, angle(written[i])));

    ctx.font = figureFont();
    ctx.fillStyle = ink.text;
    const every = radius < 230 ? 30 : 15;
    for (let lon = 0; lon < 360; lon += every) {
      this._around(this.hours ? hourLabel(lon) : lonLabel(lon), at, outer + DIAL.figures, angle(lon));
    }
  }

  /** A word on the ring, turned with it and never upside down. */
  _around(text, at, r, angle) {
    const { ctx } = this;
    const below = Math.sin(angle) > 0;
    ctx.save();
    ctx.translate(at[0] + r * Math.cos(angle), at[1] + r * Math.sin(angle));
    ctx.rotate(angle + (below ? -1 : 1) * (Math.PI / 2));
    ctx.fillText(text, 0, 0.5);
    ctx.restore();
  }

  /** The scale along the edge of the page: two rules, bars between them, divisions and figures. */
  _scale(w, h) {
    const { ctx, ink } = this;
    const depth = neatRoom(w);
    const { rule, bars } = w <= NARROW ? SCALE_NARROW : SCALE;
    const [right, bottom] = [w - depth, h - depth];

    ctx.fillStyle = ink.ground;
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.rect(depth, depth, w - 2 * depth, h - 2 * depth);
    ctx.fill('evenodd');

    this.covered = this.paper();
    this._side([depth, depth], [right, depth], [0, -1], 0);
    this._side([depth, bottom], [right, bottom], [0, 1], 0);
    this._side([depth, depth], [depth, bottom], [-1, 0], -Math.PI / 2);
    this._side([right, depth], [right, bottom], [1, 0], Math.PI / 2);

    ctx.strokeStyle = ink.line;
    ctx.lineWidth = 1;
    for (const at of [rule, bars, depth]) ctx.strokeRect(at - 0.5, at - 0.5, w - 2 * at + 1, h - 2 * at + 1);
    ctx.fillStyle = ink.ground;
    for (const [x, y] of [
      [rule, rule],
      [right, rule],
      [rule, bottom],
      [right, bottom],
    ]) {
      ctx.fillRect(x - 0.5, y - 0.5, depth - rule, depth - rule);
      ctx.strokeRect(x - 0.5, y - 0.5, depth - rule, depth - rule);
    }
  }

  /**
   * One side of the scale: read the sky beside it and mark it off.
   *
   * @param {number[]} from the ends of its inner rule
   * @param {number[]} to
   * @param {number[]} out the way to the edge of the page
   * @param {number} turn how the figures are turned, in radians
   */
  _side(from, to, out, turn) {
    const { ctx, ink } = this;
    const narrow = this.host.clientWidth <= NARROW;
    const { rule, bars, minor } = narrow ? SCALE_NARROW : SCALE;
    const depth = neatRoom(this.host.clientWidth);
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const n = Math.max(2, Math.round(length / PITCH));
    const pitch = length / n;
    const along = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    const sky = [];
    for (let i = 0; i <= n; i++) {
      let px = [from[0] + along[0] * i * pitch, from[1] + along[1] * i * pitch];
      if (this.covered) {
        // Across to the paper, and just inside it.
        const [left, top, right, bottom] = this.covered;
        const hold = (v, a, b) => Math.min(Math.max(v, a + 1), b - 1);
        px = along[0] ? [px[0], hold(px[1], top, bottom)] : [hold(px[0], left, right), px[1]];
      }
      const coordinate = this.map.getCoordinateFromPixel(px);
      sky.push(coordinate ? this.read(coordinate) : null);
    }

    // Leave a side the chart hardly reaches blank.
    if (sky.filter(Boolean).length < n * LEAST) return;

    // Whichever of the two coordinates this side cuts across more often is the one it reports.
    const lon = sky.map((s) => (s ? s[0] : null));
    const lat = sky.map((s) => (s && s[1] !== null && Math.abs(s[1]) <= 90 ? s[1] : null));
    const byLon = crossings(lon, 5, true).length >= crossings(lat, 5, false).length;
    const values = byLon ? lon : lat;

    // Right ascension is written in hours wherever this side passes enough of them to be read by.
    const inHours = byLon && this.hours && crossings(values, 15, true).length > 2;
    const steps = inHours ? HOUR_STEPS : byLon ? LON_STEPS : LAT_STEPS;
    const step = stepFor(values, steps, pitch, byLon);

    // A place on the scale, by how far along the side it is and how deep from the page's edge.
    const place = (at, deep) => [
      from[0] + along[0] * at * pitch + out[0] * (depth - deep),
      from[1] + along[1] * at * pitch + out[1] * (depth - deep),
    ];
    const minors = crossings(values, MINOR[step], byLon);
    const majors = crossings(values, step, byLon);

    ctx.lineWidth = bars - rule;
    ctx.strokeStyle = ink.bar;
    ctx.globalAlpha = 0.34;
    ctx.beginPath();
    for (const [a, b] of barsOf(minors, MINOR[step])) {
      ctx.moveTo(...place(a, (rule + bars) / 2));
      ctx.lineTo(...place(b, (rule + bars) / 2));
    }
    ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.lineWidth = 1;
    for (const [marks, end, colour] of [
      [minors, minor, ink.line],
      [majors, depth, ink.strong],
    ]) {
      ctx.strokeStyle = colour;
      ctx.beginPath();
      for (const { at } of marks) {
        ctx.moveTo(...place(at, bars));
        ctx.lineTo(...place(at, end));
      }
      ctx.stroke();
    }
    if (narrow) return;

    ctx.font = figureFont();
    ctx.fillStyle = ink.text;
    ctx.textAlign = 'left';
    const write = inHours ? hourLabel : byLon ? lonLabel : decLabel;
    let last = -Infinity;
    for (const { at, value } of majors) {
      const run = at * pitch;
      if (run - last < LABEL_GAP || run < LABEL_GAP || length - run < LABEL_GAP) continue;
      last = run;
      ctx.save();
      ctx.translate(...place(at, (bars + depth) / 2));
      ctx.rotate(turn);
      ctx.fillText(write(value), 4, 0.5);
      ctx.restore();
    }
    ctx.textAlign = 'center';
  }
}
