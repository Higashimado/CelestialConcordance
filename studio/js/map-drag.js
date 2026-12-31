/** map-drag.js - one pointer drag on the map, reported in full resolution image pixels. */

import { DragPan, DragRotate, DragZoom } from '../../vendor/js/cc-vendor.js';

// Shared by the alignment and point tools. Suspend every map drag, not only the pan: OpenLayers'
// box zoom (Shift) and rotate (Alt+Shift) share the alignment tool's modifiers.

// A press stays a click until the pointer travels this far, since both tools use clicks.
const THRESHOLD_PX = 3;

export function mapDragger(map, chart) {
  const own = map
    .getInteractions()
    .getArray()
    .filter((i) => i instanceof DragPan || i instanceof DragZoom || i instanceof DragRotate);
  const suspend = (on) => {
    for (const i of own) i.setActive(!on);
  };
  let active = null;

  const imageAt = (ev) => {
    const c = map.getEventCoordinate(ev);
    return c ? chart.mapToImage(c[0], c[1]) : null;
  };

  const onMove = (ev) => {
    if (!active) return;
    if (!active.moved) {
      const travelled = Math.hypot(ev.clientX - active.clientX, ev.clientY - active.clientY);
      if (travelled < THRESHOLD_PX) return;
      active.moved = true;
    }
    const at = imageAt(ev);
    if (!at) return;
    active.last = at;
    active.onMove(at, ev);
  };

  const onUp = () => {
    if (!active) return;
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onUp);
    removeEventListener('pointercancel', onUp);
    const gesture = active;
    active = null;
    if (gesture.suspendMap) suspend(false);
    gesture.onEnd(gesture.moved, gesture.last);
  };

  return {
    // suspend: hand the map's own drags to a tool, or give them back.
    suspend,
    imageAt,

    // begin(ev, h) starts a gesture from a pointerdown and returns whether it did. h.onMove(pixels,
    // ev) reports image pixels; h.onEnd(travelled, pixels) reports false for a click; h.suspendMap
    // is for a tool not already holding the map's drags off.
    begin(ev, h) {
      const at = imageAt(ev);
      if (!at) return false;
      active = { at, last: at, moved: false, clientX: ev.clientX, clientY: ev.clientY, ...h };
      if (h.suspendMap) suspend(true);
      addEventListener('pointermove', onMove);
      addEventListener('pointerup', onUp);
      addEventListener('pointercancel', onUp);
      return true;
    },
  };
}
