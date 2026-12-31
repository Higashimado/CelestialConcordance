/** align.js - putting the predicted sky over the stone by hand, before any star is matched. */

import { canonicalise } from '../../js/fit/model.js';
import { t } from '../../js/i18n.js';

// The handles edit the model's own parameters, the seed the solver starts from. Without rough
// alignment the candidate ranking offers the wrong stars for every click.
const RAD = 180 / Math.PI;

// Scale slider range as factors below and above the chart's opening scale, wide on purpose.
const S_BELOW = 6;
const S_ABOVE = 5;

/** The scale slider's ends, for a chart whose opening scale is this many pixels a degree. */
export function scaleRange(seedS) {
  return [seedS / S_BELOW, seedS * S_ABOVE];
}

const NUDGE_PX = 20;
const NUDGE_FAST = 200;

// Nearer the pole than this, angle and radius are noise, so refuse rotate and scale drags.
const MIN_RADIUS_DEG = 1.5;

export class Alignment {
  /**
   * @param {Object} dragger from mapDragger, shared with the point tool
   * @param {Object} o
   * @param {function(): Object} o.read the parameters in force
   * @param {function(Object, boolean): void} o.apply a patch, and whether a gesture is in progress
   * @param {function(string): void} o.say one line for the status area
   * @param {HTMLElement} o.target the map element, for the cursor
   * @param {number} o.seedS the chart's opening scale in pixels per degree
   */
  constructor(dragger, o) {
    this.dragger = dragger;
    this.read = o.read;
    this.apply = o.apply;
    this.say = o.say;
    this.el = o.target;
    [this.sMin, this.sMax] = scaleRange(o.seedS);
    this.armed = false;
    this.drag = null;
  }

  /**
   * Arming suspends all the map's drags: OpenLayers claims Shift and Alt drags for box zoom and
   * rotate, which this tool uses to turn and resize.
   */
  setArmed(on) {
    this.armed = on;
    this.dragger.suspend(on);
    this.el.classList.toggle('is-aligning', on);
    if (!on) this.drag = null;
  }

  // ---- Parameter edits ----

  /** Wrapped and canonical, so a slider dragged past a turn cannot leave 461 degrees. */
  setAzimuth(phi0) {
    this.apply(canonicalise({ ...this.read(), phi0 }), false);
  }

  setScale(s) {
    this.apply({ ...this.read(), s: clamp(s, this.sMin, this.sMax) }, false);
  }

  /**
   * Chirality mirrors the chart (-1 sky view, +1 globe view); a negative scale does
   * not. Written into the document, so a reader can overrule the catalogue row.
   */
  setMirrored(mirrored) {
    this.apply({ ...this.read(), chirality: mirrored ? -1 : 1 }, false);
  }

  nudge(dx, dy, fast) {
    const step = fast ? NUDGE_FAST : NUDGE_PX;
    const p = this.read();
    this.apply({ ...p, cx: p.cx + dx * step, cy: p.cy + dy * step }, false);
  }

  // ---- Gestures ----

  /** @returns {boolean} whether this pointerdown was taken. */
  onPointerDown(ev) {
    if (!this.armed || ev.button !== 0) return false;
    const at = this.dragger.imageAt(ev);
    if (!at) return false;
    const p = this.read();
    const radius = Math.hypot(at[0] - p.cx, at[1] - p.cy);
    const mode = ev.shiftKey ? 'turn' : ev.altKey ? 'size' : 'move';
    if (mode !== 'move' && radius < MIN_RADIUS_DEG * p.s) {
      this.say(t('studio.align.grab_wider'));
      return false;
    }
    ev.preventDefault();
    this.drag = { mode, base: p, at, angle: screenAngle(at, p), radius };
    return this.dragger.begin(ev, {
      onMove: (now) => this._move(now),
      onEnd: () => {
        this.drag = null;

        // Reproject the catalogue only at gesture end, never per pointer move.
        this.apply(this.read(), false);
      },
    });
  }

  _move(now) {
    if (!this.drag) return;
    const { mode, base, at } = this.drag;

    if (mode === 'move') {
      this.apply({ ...base, cx: base.cx + (now[0] - at[0]), cy: base.cy + (now[1] - at[1]) }, true);
      this.say(t('studio.align.moved', { dx: Math.round(now[0] - at[0]), dy: Math.round(now[1] - at[1]) }));
      return;
    }
    if (mode === 'turn') {
      // Stars sit at (right ascension - phi0), so turn phi0 against the drag.
      const turned = screenAngle(now, base) - this.drag.angle;
      const p = canonicalise({ ...base, phi0: base.phi0 - turned });
      this.apply(p, true);
      this.say(t('studio.align.phi0', { deg: p.phi0.toFixed(1) }));
      return;
    }
    const radius = Math.hypot(now[0] - base.cx, now[1] - base.cy);
    const s = clamp((base.s * radius) / this.drag.radius, this.sMin, this.sMax);
    this.apply({ ...base, s }, true);
    this.say(t('studio.align.px_per_deg', { px: s.toFixed(2) }));
  }
}

/** Angle of an image point about the centre as the model measures it: right ascension - phi0. */
function screenAngle(at, p) {
  return Math.atan2(at[0] - p.cx, p.chirality * (at[1] - p.cy)) * RAD;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
