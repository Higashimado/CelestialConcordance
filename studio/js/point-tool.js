/** point-tool.js - dragging a control point to a better dot, and taking one back. */

import { t } from '../../js/i18n.js';

// Markers drag to a better dot and the right button removes one; both go through the document's
// operation log, so both undo.
export class PointTool {
  /**
   * @param {Object} dragger from mapDragger, shared with the alignment tool
   * @param {Object} o
   * @param {function(): boolean} o.enabled false while another tool owns the drag
   * @param {function(): import('./doc.js').GcpDocument} o.doc
   * @param {import('./overlay-layer.js').OverlayLayer} o.overlay
   * @param {function(number, number): (string|null)} o.hitTest screen pixels to point id
   * @param {function(string): void} o.onSelect
   * @param {function(string): void} o.say
   * @param {function(string): string} o.label how a point reads, for the status line
   */
  constructor(dragger, o) {
    this.dragger = dragger;
    this.enabled = o.enabled;
    this.doc = o.doc;
    this.overlay = o.overlay;
    this.hitTest = o.hitTest;
    this.onSelect = o.onSelect;
    this.say = o.say;
    this.label = o.label;
    this._dragged = false;
  }

  /**
   * Whether the gesture just ended was a drag, which OpenLayers also reports as a click. Reading
   * clears it.
   */
  consumeDrag() {
    const was = this._dragged;
    this._dragged = false;
    return was;
  }

  /** @returns {boolean} whether this pointerdown was taken. */
  onPointerDown(ev, pixel) {
    // Before anything is tested: a press on bare paper has to be free to become a click.
    this._dragged = false;
    if (!this.enabled() || ev.button !== 0) return false;
    const id = this.hitTest(pixel[0], pixel[1]);
    if (!id) return false;
    const point = this.doc().byId(id);
    if (!point) return false;

    const from = [...point.resource];

    // A flag may be taken up by its cloth, and its foot must not jump to the pointer.
    const press = this.dragger.imageAt(ev) || from;
    const foot = (at) => [at[0] + from[0] - press[0], at[1] + from[1] - press[1]];
    return this.dragger.begin(ev, {
      suspendMap: true,
      onMove: (pointer) => {
        const at = foot(pointer);

        // Shown only; committing each move would fill the undo log with one gesture.
        this.overlay.setDragging({ id, at });
        this.say(
          t('studio.tool.moved', {
            name: this.label(id),
            dx: Math.round(at[0] - from[0]),
            dy: Math.round(at[1] - from[1]),
          })
        );
      },
      onEnd: (moved, pointer) => {
        this.overlay.setDragging(null);
        if (!moved) return;
        this._dragged = true;
        this.doc().update(id, { resource: foot(pointer) });
        this.onSelect(id);
        this.say(t('studio.tool.committed', { name: this.label(id) }));
      },
    });
  }

  /**
   * Right button removes a point or dismisses the picker. Elsewhere keep the native menu.
   */
  onContextMenu(ev, pixel, pickerOpen, cancelPicker) {
    if (pickerOpen) {
      ev.preventDefault();
      cancelPicker();
      return true;
    }
    const id = this.hitTest(pixel[0], pixel[1]);
    if (!id) return false;
    ev.preventDefault();
    const name = this.label(id);
    this.doc().remove(id);
    this.say(t('studio.tool.removed', { name }));
    return true;
  }
}
