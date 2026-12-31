/** overlay-layer.js - asterism lines, control points and residual arrows on one canvas. */

import { Layer, applyTransform } from '../../vendor/js/cc-vendor.js';
import { skyOfDate } from '../../js/star-catalog.js';
import { canvasFont } from '../../js/tokens.js';
import { graticuleLines, paintGraticule, strokeCased, strokePolylines } from '../../js/graticule.js';
import { asterismPaths } from '../../js/asterisms.js';
import { fromFrame } from '../../js/sky-frame.js';
import { lodgePaths, boundaryPaths } from '../../js/sky-boundaries.js';
import { residualScale } from './residual-scale.js';

// Grid floor where a chart states no circles: the stone's outer circle, declination -55.
const DEFAULT_DEC_FLOOR = -55;

// Residual arrows are dimmed, the hovered one lifted, or the field hides the engraving.
const ARROW_ALPHA = 0.45;

// One canvas for everything derived from the model, redrawn together.

// A control point is a cross: half width in px, centre gap of a proposed one, held scale.
const POINT = { arm: 6, gap: 2.5 };
const POINT_HELD = 1.4;

// Above this many points in sight they are drawn small and only the held one is numbered.
const CROWD = 90;
const POINT_IN_CROWD = 0.7;

// Point numbers are digits, so the 11px Latin floor applies.
function labelFont() {
  return canvasFont('--fs-micro', '11px');
}

// Star names can be Chinese, which needs 12px or larger.
function nameFont() {
  return canvasFont('--fs-note', '12px');
}

// Plate height follows the font size.
function plateHeight(ctx) {
  const size = parseFloat(ctx.font) || 12;
  return Math.round(size * 1.7);
}

export class OverlayLayer extends Layer {
  /**
   * @param {Object} o
   * @param {import('../../js/star-catalog.js').StarCatalog} o.catalog
   * @param {{lines: number[][]}[]} o.groups the figures of the sky culture being read
   * @param {string} o.groupKey which culture those are, for the cache
   * @param {{hip: number, index: number}[]} [o.lodges] the lunar lodges, for their dividers
   * @param {Object[]} [o.edges] the IAU boundary edges, in their own B1875 frame
   * @param {function(): Object} o.params current model parameters
   * @param {function(number, number): (number[]|null)} o.skyToImage of-date sky to image
   *        pixels through whichever transformation is in force. Injected rather than
   *        computed here, because the workbench can draw through the projection model or
   *        through any of the fitted warps and the overlay should not know which.
   * @param {function(number, number): number[]} o.imageToMap
   * @param {number[]} [o.circles] polar distance of each engraved circle on this chart
   * @param {number} [o.decFloor] the declination this chart stops at
   * @param {function(): number} [o.growth] mark weight relative to the opening size
   */
  constructor(o) {
    super({ properties: { name: 'overlay' } });
    this.catalog = o.catalog;

    // A chart with no engraved circles draws none.
    this.circles = o.circles || [];
    this.decFloor = Number.isFinite(o.decFloor) ? o.decFloor : DEFAULT_DEC_FLOOR;
    this.groups = o.groups || [];
    this.groupKey = o.groupKey || 'song';

    // Shared with the star layer and candidate ranking: positions are computed once per epoch.
    this.skyOf = o.sky || skyOfDate(o.catalog);
    this.getParams = o.params;
    this.skyToImage = o.skyToImage;
    this.growth = o.growth || (() => 1);
    this.imageToMap = o.imageToMap;

    this.doc = null;
    this.residualsByHip = new Map();
    this.showLines = true;
    this.lodges = o.lodges || [];
    this.showLodges = false;
    this.edges = o.edges || [];
    this.showBounds = false;
    this._boundPaths = null;
    this._boundsFor = null;
    this._lodgePaths = null;
    this._lodgesFor = null;
    this.showCircles = true;
    this.showResiduals = true;

    // Off by default: it competes with the engraving.
    this.showGraticule = false;
    this._graticule = null;
    this._graticuleEpoch = null;

    // The slider's value overwrites this at boot.
    this.exaggeration = 6;

    // View resolution at opening, so one factor means one apparent length.
    this.taperReference = undefined;

    // The tapered factor of the last frame; the interface prints this one.
    this.scaleInForce = this.exaggeration;

    // Fades the predicted sky only; control points and residuals keep their own strength.
    this.skyAlpha = 1;
    this.hoverId = null;
    this.selectedId = null;
    this.pending = null;

    // Where a point is being held, before the move is committed to the document.
    this.dragging = null;

    // The catalogue star under the cursor, named. {x, y, text, ring} in screen pixels.
    this.starHover = null;

    // The picker's shortlist and the candidate in hand, marked on the chart.
    this.candidates = null;
    this.candidateHip = null;
    this.colours = {};

    this.container = document.createElement('div');
    this.container.className = 'ol-layer cc-overlay';
    Object.assign(this.container.style, { position: 'absolute', width: '100%', height: '100%', pointerEvents: 'none' });
    this.canvas = document.createElement('canvas');
    Object.assign(this.canvas.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%' });
    this.container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');

    this._paths = null;
    this._epoch = null;
    this._hits = [];
  }

  /** The figures of another sky culture, which is another set of chains over one sky. */
  setGroups(groups, key) {
    this.groups = groups || [];
    this.groupKey = key;
    this._epoch = null;
    this.changed();
  }

  setDocument(doc) {
    this.doc = doc;
    this.changed();
  }

  /**
   * Where an image pixel lands on the showing canvas: itself with y flipped on the chart canvas,
   * out through the sky on a sky canvas.
   */
  setImageToMap(fn) {
    this.imageToMap = fn;
    this.changed();
  }

  setSkyToImage(fn) {
    this.skyToImage = fn;
    this.changed();
  }

  /**
   * The residual arrows, from whichever transformation is drawing.
   * @param {Array<{hip: number, predicted: number[], normalised: number}>|null} list
   */
  setResiduals(list) {
    this.residualsByHip = new Map((list || []).map((p) => [p.hip, p]));
    this.changed();
  }

  setColours(colours) {
    this.colours = colours;
    this.changed();
  }

  setSkyAlpha(alpha) {
    this.skyAlpha = alpha;
    this.changed();
  }

  setPending(imageXY) {
    this.pending = imageXY;
    this.changed();
  }

  /** @param {{id: string, at: number[]}|null} held */
  setDragging(held) {
    this.dragging = held;
    this.changed();
  }

  /**
   * Name the star under the cursor.
   *
   * @param {{x: number, y: number, text: string}|null} hovered screen pixels
   */
  setStarHover(hovered) {
    const same =
      (!hovered && !this.starHover) ||
      (hovered && this.starHover && hovered.text === this.starHover.text && hovered.x === this.starHover.x);
    if (same) return;
    this.starHover = hovered;
    this.changed();
  }

  setHover(id) {
    if (this.hoverId === id) return;
    this.hoverId = id;
    this.changed();
  }

  /**
   * The shortlist to mark on the chart, in the order the picker lists it.
   *
   * @param {Array|null} list candidates as the finder returns them, or null to clear
   */
  setCandidates(list) {
    this.candidates = list && list.length ? list : null;
    this.candidateHip = null;
    this.changed();
  }

  /** Which candidate is in hand, whether by pointer or by arrow key. */
  setCandidateHover(hip) {
    if (this.candidateHip === hip) return;
    this.candidateHip = hip;
    this.changed();
  }

  /**
   * Where a control point is on screen, or null off canvas. Read off the hit index, so a dragged
   * point answers where it is held.
   */
  screenOf(id) {
    const hit = this._hits.find((h) => h.id === id);
    return hit ? [hit.x, hit.y] : null;
  }

  setSelected(id) {
    this.selectedId = id;
    this.changed();
  }

  /** The control point nearest a screen position, for click and hover. */
  hitTest(px, py, tolerance = 12) {
    let best = null;
    for (const h of this._hits) {
      const d = Math.hypot(h.x - px, h.y - py);
      if (d <= tolerance && (!best || d < best.d)) best = { id: h.id, d };
    }
    return best ? best.id : null;
  }

  // ---- Rendering ----

  render(frameState) {
    const [w, h] = frameState.size;
    const dpr = Math.min(frameState.pixelRatio, 2);
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const params = this.getParams();
    const t = frameState.coordinateToPixelTransform;

    // A point off this canvas is NaN; canvas path and text calls ignore it, so no null checks.
    const toScreen = (imageX, imageY) => {
      const pt = this.imageToMap(imageX, imageY);
      if (!pt) return [NaN, NaN];
      applyTransform(t, pt);
      return pt;
    };

    this.scaleInForce = residualScale(this.exaggeration, frameState.viewState.resolution, this.taperReference);

    if (this.showGraticule) this._drawGraticule(ctx, params, toScreen, [w, h]);
    if (this.showCircles) this._drawCircles(ctx, params, toScreen);
    if (this.showBounds) this._drawBounds(ctx, params, toScreen);
    if (this.showLodges) this._drawLodges(ctx, params, toScreen);
    if (this.showLines) this._drawAsterisms(ctx, params, toScreen);
    this._drawMarks(ctx, toScreen, w, h);
    this._drawPoints(ctx, toScreen, w, h);
    if (this.candidates) this._drawCandidates(ctx, toScreen);
    if (this.pending) this._drawPending(ctx, toScreen);
    if (this.starHover) this._drawStarName(ctx, w);
    return this.container;
  }

  /**
   * The coordinate grid through whichever transformation is drawing, so a warp's distortion shows.
   */
  _drawGraticule(ctx, params, toScreen, size) {
    if (this._graticuleEpoch !== `${params.epoch}/${params.frame}`) {
      this._graticule = graticuleLines({
        year: params.epoch,
        raStep: 15,
        decStep: 10,
        decFloor: this.decFloor,
        frame: params.frame,
      });
      this._graticuleEpoch = `${params.epoch}/${params.frame}`;
    }

    // The grid is stated about the pole the chart is drawn about.
    const project = (lon, lat) => {
      const q = this.skyToImage(...fromFrame(lon, lat, params.epoch, params.frame));
      return q ? toScreen(q[0], q[1]) : null;
    };
    paintGraticule(ctx, {
      lines: this._graticule,
      frame: params.frame,
      toScreen: project,
      size,
      alpha: this.skyAlpha,
      ringed: this.ringed?.() ?? false,
      colours: {
        grid: this.colours.hair || '#322e29',
        mark: this.colours.accent2 || '#7f8f86',
        ink: this.colours.inkNote || '#8f867a',
        ground: this.colours.ground || '#1c1a17',
      },
    });
  }

  _drawCircles(ctx, params, toScreen) {
    ctx.globalAlpha = this.skyAlpha;
    ctx.strokeStyle = this.colours.hair || 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);

    // Sweep right ascension from zero: a warp has no azimuth origin.
    for (const pd of this.circles) {
      ctx.beginPath();
      let started = false;
      for (let a = 0; a <= 72; a++) {
        const q = this.skyToImage(a * 5, 90 - pd);
        if (!q) {
          started = false;
          continue;
        }
        const pt = toScreen(q[0], q[1]);
        if (!started) {
          ctx.moveTo(pt[0], pt[1]);
          started = true;
        } else ctx.lineTo(pt[0], pt[1]);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  /** The Song asterisms as currently predicted, to compare with the carving. */
  /** The lodge dividers as predicted, to compare with those cut into the stone. */
  /** The 88 constellation boundaries, through whichever transformation is drawing. */
  _drawBounds(ctx, params, toScreen) {
    const key = `${params.epoch}/${this.decFloor}`;
    if (key !== this._boundsFor) {
      this._boundPaths = boundaryPaths(this.edges, params.epoch, this.decFloor);
      this._boundsFor = key;
    }
    ctx.save();
    ctx.strokeStyle = this.colours.hair || '#322e29';
    ctx.globalAlpha = 0.55 * this.skyAlpha;
    ctx.lineWidth = this.growth();
    ctx.setLineDash([2, 3].map((v) => v * this.growth()));
    strokePolylines(ctx, this._boundPaths, (ra, dec) => {
      const q = this.skyToImage(ra, dec);
      return q ? toScreen(q[0], q[1]) : null;
    });
    ctx.restore();
  }

  _drawLodges(ctx, params, toScreen) {
    const key = `${params.epoch}/${this.decFloor}`;
    if (key !== this._lodgesFor) {
      this._lodgePaths = lodgePaths(this.lodges, this.catalog, this.skyOf(params.epoch), this.decFloor).map(
        (l) => l.points
      );
      this._lodgesFor = key;
    }
    ctx.save();
    ctx.strokeStyle = this.colours.accent2 || '#7f8f86';
    ctx.globalAlpha = 0.6 * this.skyAlpha;
    ctx.lineWidth = this.growth();
    ctx.setLineDash([4, 4].map((v) => v * this.growth()));
    strokePolylines(ctx, this._lodgePaths, (ra, dec) => {
      const q = this.skyToImage(ra, dec);
      return q ? toScreen(q[0], q[1]) : null;
    });
    ctx.restore();
  }

  _drawAsterisms(ctx, params, toScreen) {
    const key = `${this.groupKey}/${params.epoch}`;
    if (this._epoch !== key) {
      this._paths = asterismPaths(this.groups, this.catalog, this.skyOf(params.epoch));
      this._epoch = key;
    }

    // Figure chains are sky coordinates, so this transformation shapes them here.
    strokeCased(
      ctx,
      this._paths,
      (ra, dec) => {
        const q = this.skyToImage(ra, dec);
        return q ? toScreen(q[0], q[1]) : null;
      },
      { line: this.colours.accent, rim: this.colours.rim, alpha: 0.62 * this.skyAlpha, width: this.growth() }
    );
    ctx.globalAlpha = 1;
  }

  _drawPoints(ctx, toScreen, w, h) {
    this._hits.length = 0;
    if (!this.doc) return;
    const residuals = this.residualsByHip;

    ctx.font = labelFont();
    ctx.textBaseline = 'middle';
    const inSight = this.doc.gcps.filter((g) => {
      const [x, y] = toScreen(g.resource[0], g.resource[1]);
      return x > 0 && y > 0 && x < w && y < h;
    });
    const crowded = inSight.length > CROWD;
    this.doc.gcps.forEach((g, index) => {
      // A dragged point is drawn at the pointer.
      const held = this.dragging && this.dragging.id === g.id ? this.dragging.at : g.resource;
      const pt = toScreen(held[0], held[1]);
      if (pt[0] < -40 || pt[1] < -40 || pt[0] > w + 40 || pt[1] > h + 40) return;
      this._hits.push({ id: g.id, x: pt[0], y: pt[1] });

      const selected = g.id === this.selectedId || (this.dragging && this.dragging.id === g.id);
      const hovered = g.id === this.hoverId;

      const info = residuals.get(g.hip);
      if (this.showResiduals && info && info.predicted && Number.isFinite(info.dx)) {
        // From the predicted position to the engraved one, exaggerated by the printed factor.
        const from = toScreen(info.predicted[0], info.predicted[1]);
        const scale = this.scaleInForce;
        const tip = [from[0] + (pt[0] - from[0]) * scale, from[1] + (pt[1] - from[1]) * scale];
        const lift = selected || hovered;
        this._drawArrow(ctx, from, tip, this._residualColour(info), lift ? 1 : ARROW_ALPHA);
      }
      this._drawPoint(ctx, pt, {
        colour: selected ? this.colours.spark : g.enabled ? this.colours.gcp : this.colours.ink3,
        size: selected || hovered ? POINT_HELD : crowded ? POINT_IN_CROWD : 1,
        // Open in the middle where a machine proposed the point, whole where a reader placed it.
        open: g.source === 'proposed',
        struck: !g.enabled,
        label: crowded && !selected && !hovered ? '' : String(index + 1),
      });
    });
  }

  /** An upright cross, and one turned on its corner for a point that is switched off. */
  _drawPoint(ctx, [x, y], { colour, size, open, struck, label }) {
    const arm = POINT.arm * size;
    strokeCross(ctx, [x, y], {
      arm,
      gap: open ? POINT.gap * size : 0,
      turn: struck ? Math.PI / 4 : 0,
      width: Math.max(1.2, 1.6 * Math.min(size, 1)),
      colour,
      ground: this.colours.ground,
    });

    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = this.colours.ground;
    ctx.strokeText(label, x + 4, y - arm);
    ctx.fillStyle = colour;
    ctx.fillText(label, x + 4, y - arm);
  }

  /** Marks: places pointed at with no star named. Square, unlike any star or point. */
  _drawMarks(ctx, toScreen, w, h) {
    if (!this.doc || !this.doc.marks.length) return;
    const side = 4.5;
    ctx.save();
    ctx.strokeStyle = this.colours.accent || '#7fb2c8';
    ctx.lineWidth = 1.6;
    for (const mark of this.doc.marks) {
      const pt = toScreen(mark.resource[0], mark.resource[1]);
      if (pt[0] < -40 || pt[1] < -40 || pt[0] > w + 40 || pt[1] > h + 40) continue;
      ctx.strokeRect(pt[0] - side, pt[1] - side, side * 2, side * 2);
    }
    ctx.restore();
  }

  /**
   * A residual arrow: the head gives direction, telling it from an asterism line, and the ring at
   * the tail is the model's position.
   */
  _drawArrow(ctx, from, tip, colour, alpha) {
    const dx = tip[0] - from[0];
    const dy = tip[1] - from[1];
    const length = Math.hypot(dx, dy);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    ctx.arc(from[0], from[1], 2.5, 0, Math.PI * 2);
    ctx.stroke();

    // One exit, because the alpha is context state: leaving early with it still set would
    // hand the dimmed value to the marker and the label drawn straight after.
    if (length >= 5) {
      const ux = dx / length;
      const uy = dy / length;

      // Started clear of the ring and stopped clear of the marker, so neither end of the
      // arrow is buried in the thing it points from or at.
      const x0 = from[0] + ux * 3.5;
      const y0 = from[1] + uy * 3.5;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(tip[0], tip[1]);
      ctx.stroke();

      const head = Math.min(7, length * 0.4);
      const wing = 0.42;
      ctx.beginPath();
      ctx.moveTo(
        tip[0] - head * (ux * Math.cos(wing) - uy * Math.sin(wing)),
        tip[1] - head * (uy * Math.cos(wing) + ux * Math.sin(wing))
      );
      ctx.lineTo(tip[0], tip[1]);
      ctx.lineTo(
        tip[0] - head * (ux * Math.cos(wing) + uy * Math.sin(wing)),
        tip[1] - head * (uy * Math.cos(wing) - ux * Math.sin(wing))
      );
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
  }

  _residualColour(info) {
    // Grade relative to the current scatter. Never --accent: it is the line colour.
    const n = info.normalised;
    if (!Number.isFinite(n)) return this.colours.accent2 || '#7f8f86';
    if (n > 3) return this.colours.danger || '#d86357';
    if (n > 1) return this.colours.gcp || '#d9a441';
    return this.colours.accent2 || '#7f8f86';
  }

  /**
   * The hovered star's name on a plate, since halo text is unreadable over a rubbing. The plate
   * flips left near the edge.
   */
  _drawStarName(ctx, w) {
    const { x, y, text, ring } = this.starHover;
    ctx.font = nameFont();
    ctx.textBaseline = 'middle';
    const padding = 5;
    const width = ctx.measureText(text).width + padding * 2;
    const height = plateHeight(ctx);
    const flip = x + 14 + width > w;
    const left = flip ? x - 14 - width : x + 14;
    const top = y - height / 2;

    ctx.globalAlpha = 0.92;
    ctx.fillStyle = this.colours.ground || '#1c1a17';
    ctx.fillRect(left, top, width, height);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = this.colours.hair || '#322e29';
    ctx.lineWidth = 1;
    ctx.strokeRect(left + 0.5, top + 0.5, width - 1, height - 1);

    // The ring marks which dot is being named, since the plate sits clear of it. A control point
    // under the pointer is drawn larger instead, because a cross in a ring reads as a gunsight.
    if (ring) {
      ctx.strokeStyle = this.colours.star || '#f4efe4';
      ctx.beginPath();
      ctx.arc(x, y, ring, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = this.colours.ink || '#e9e3d6';
    ctx.fillText(text, left + padding, y);
  }

  /**
   * The picker's shortlist, ringed and numbered with its row numbers (also the number keys).
   * Candidates the transformation cannot place are skipped.
   */
  _drawCandidates(ctx, toScreen) {
    ctx.font = labelFont();
    ctx.textBaseline = 'middle';
    this.candidates.forEach((c, index) => {
      if (!c.predicted || !Number.isFinite(c.predicted[0]) || !Number.isFinite(c.predicted[1])) return;
      const pt = toScreen(c.predicted[0], c.predicted[1]);
      if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) return;
      const current = c.hip === this.candidateHip;

      // Spark marks only the candidate in hand.
      ctx.globalAlpha = current ? 1 : 0.55;
      ctx.strokeStyle = current ? this.colours.spark || '#c03b2d' : this.colours.accent || '#c9b58c';
      ctx.lineWidth = current ? 2 : 1.2;
      ctx.beginPath();
      ctx.arc(pt[0], pt[1], current ? 11 : 9, 0, Math.PI * 2);
      ctx.stroke();

      const label = String(index + 1);
      const lx = pt[0] + (current ? 13 : 11);
      const ly = pt[1] - (current ? 11 : 9);
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = this.colours.ground || '#1c1a17';
      ctx.strokeText(label, lx, ly);
      ctx.fillStyle = current ? this.colours.spark || '#c03b2d' : this.colours.accent || '#c9b58c';
      ctx.fillText(label, lx, ly);
    });
    ctx.globalAlpha = 1;
  }

  /** Where the chart was clicked, until a star is named there: the future cross, larger. */
  _drawPending(ctx, toScreen) {
    const at = toScreen(this.pending[0], this.pending[1]);
    strokeCross(ctx, at, { arm: 12, width: 2, colour: this.colours.spark || '#b8382b', ground: this.colours.ground });
  }
}

/**
 * Four arms about a place, drawn first wide in the ground colour to part the engraving.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number[]} at
 * @param {Object} o
 * @param {number} o.arm how far each arm reaches, in pixels
 * @param {number} [o.gap] how far from the middle it starts
 * @param {number} [o.turn] in radians
 */
function strokeCross(ctx, [x, y], { arm, gap = 0, turn = 0, width, colour, ground }) {
  ctx.lineCap = 'butt';
  for (const [stroke, wide, edge] of [
    [ground, width + 2, 1],
    [colour, width, 0],
  ]) {
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const [c, s] = [Math.cos(turn + (i * Math.PI) / 2), Math.sin(turn + (i * Math.PI) / 2)];
      const from = Math.max(0, gap - edge);
      ctx.moveTo(x + c * from, y + s * from);
      ctx.lineTo(x + c * (arm + edge), y + s * (arm + edge));
    }
    ctx.strokeStyle = stroke;
    ctx.lineWidth = wide;
    ctx.stroke();
  }
}
