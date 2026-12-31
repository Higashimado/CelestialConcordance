/** doc.js - the control point document, and the operation log that makes undo free. */

import { t } from '../../js/i18n.js';

// Every change is an operation that can reverse itself; never mutate the state directly.
export const SCHEMA = 4;

// Version 3 added reader-chosen settings, never solver output; version 4 added marks. Bump the
// version with any new key, or an older page rewrites the file without it.
const READABLE = new Set([2, 3, 4]);

/** The settings a file may carry, and what it means for one to be absent. */
const NO_SETTINGS = {
  // The Julian year the sky was taken at when these points were placed.
  epoch: null,
  // Celestial handedness, +1 globe view or -1 sky view; kept here for charts with no row.
  chirality: null,
  // The row that was drawing, by id.
  transformation: null,
  // Where the sheet sits before there are enough points to fit anything.
  placement: null,
  // The part of the sheet that is the chart, in image pixels.
  mask: null,
  // The sheet's projection law and parameters; absent means polar azimuthal equidistant.
  projection: null,
  // Which projection was on screen and how far it was turned.
  view: null,
};

/** @typedef {{id: string, hip: number, resource: number[], enabled: boolean,
 *             source: 'hand'|'proposed', note: string}} ControlPoint */
export class GcpDocument {
  /**
   * @param {Object} [initial] a document already on disk
   * @param {{id: string, service: string, width: number, height: number, title: string}} [resource]
   *        the chart these coordinates are pixels of. A control point file is meaningless
   *        without it: the numbers are pixels of one particular image, and nothing in them
   *        says which.
   */
  constructor(initial, resource) {
    this.resource = resource || initial?.resource || null;
    this.gcps = [];
    this.marks = [];
    this.settings = { ...NO_SETTINGS };
    for (const key of Object.keys(NO_SETTINGS)) {
      if (initial?.[key] !== undefined && initial[key] !== null) this.settings[key] = initial[key];
    }
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = [];
    this.dirty = false;

    // Per document, never per module: a shared counter mints ids already in use.
    this.nextId = 1;

    // Marks use their own prefix so a mark and the point it becomes never share an id.
    this.nextMarkId = 1;
    if (initial?.gcps) {
      for (const g of initial.gcps) this.gcps.push(this._normalise(g));
      this.nextId = highestId(this.gcps, /^p([0-9]+)$/) + 1;
    }
    if (Array.isArray(initial?.marks)) {
      for (const m of initial.marks) {
        if (!Array.isArray(m?.resource)) continue;
        this.marks.push({ id: m.id || `m${this.nextMarkId++}`, resource: [m.resource[0], m.resource[1]] });
      }
      this.nextMarkId = highestId(this.marks, /^m([0-9]+)$/) + 1;
    }
  }

  _normalise(g) {
    return {
      id: g.id || `p${this.nextId++}`,
      hip: g.hip,
      resource: [g.resource[0], g.resource[1]],
      enabled: g.enabled !== false,
      source: g.source || 'hand',
      note: g.note || '',
    };
  }

  subscribe(fn) {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((f) => f !== fn);
    };
  }

  _emit(reason) {
    this.dirty = true;
    for (const fn of this.listeners) fn(this, reason);
  }

  /** Apply an operation and record its inverse. Every mutation funnels through here. */
  _apply(op) {
    op.forward(this);
    this.undoStack.push(op);

    // A new edit drops the redo branch.
    this.redoStack.length = 0;
    if (this.undoStack.length > 500) this.undoStack.shift();
    this._emit(op.label);
  }

  add(hip, resource, source = 'hand') {
    const point = this._normalise({ hip, resource, enabled: true, source, note: '' });
    this._apply({
      label: 'add',
      forward: (d) => d.gcps.push(point),
      backward: (d) => {
        d.gcps = d.gcps.filter((g) => g.id !== point.id);
      },
    });
    return point;
  }

  remove(id) {
    const index = this.gcps.findIndex((g) => g.id === id);
    if (index < 0) return;
    const point = this.gcps[index];
    this._apply({
      label: 'remove',
      forward: (d) => d.gcps.splice(index, 1),
      backward: (d) => d.gcps.splice(index, 0, point),
    });
  }

  update(id, changes) {
    const point = this.gcps.find((g) => g.id === id);
    if (!point) return;
    const before = {};
    for (const key of Object.keys(changes)) before[key] = point[key];
    this._apply({
      label: 'update',
      forward: (d) =>
        Object.assign(
          d.gcps.find((g) => g.id === id),
          changes
        ),
      backward: (d) =>
        Object.assign(
          d.gcps.find((g) => g.id === id),
          before
        ),
    });
  }

  /** Turn a point off: it stays visible and in the file, and leaves the fit. */
  toggle(id) {
    const point = this.gcps.find((g) => g.id === id);
    if (point) this.update(id, { enabled: !point.enabled });
  }

  /** Point at a place on the chart without saying which star is there. */
  addMark(resource) {
    const mark = { id: `m${this.nextMarkId++}`, resource: [resource[0], resource[1]] };
    this._apply({
      label: 'mark',
      forward: (d) => d.marks.push(mark),
      backward: (d) => {
        d.marks = d.marks.filter((m) => m.id !== mark.id);
      },
    });
    return mark;
  }

  removeMark(id) {
    const index = this.marks.findIndex((m) => m.id === id);
    if (index < 0) return;
    const mark = this.marks[index];
    this._apply({
      label: 'unmark',
      forward: (d) => d.marks.splice(index, 1),
      backward: (d) => d.marks.splice(index, 0, mark),
    });
  }

  /** Take away every point and every mark, as one operation, so that one step brings them back. */
  clear() {
    const { gcps, marks } = this;
    if (!gcps.length && !marks.length) return;
    this._apply({
      label: 'clear',
      forward: (d) => {
        d.gcps = [];
        d.marks = [];
      },
      backward: (d) => {
        d.gcps = gcps;
        d.marks = marks;
      },
    });
  }

  /** Whether the last thing done was to take everything away. */
  get discarded() {
    return this.undoStack.at(-1)?.label === 'clear';
  }

  /**
   * Turn named marks into control points as one operation, so subscribers run once and one undo
   * reverts it. A pair naming a star that already has a point is left alone.
   *
   * @param {Array<{markId: string, hip: number}>} pairs
   * @returns {number} how many marks became control points
   */
  adoptMatches(pairs) {
    const taken = new Set(this.gcps.map((g) => g.hip));
    const born = [];
    const spent = [];
    for (const pair of pairs) {
      const mark = this.marks.find((m) => m.id === pair.markId);
      if (!mark || taken.has(pair.hip)) continue;
      taken.add(pair.hip);
      spent.push(mark);
      born.push(
        this._normalise({ hip: pair.hip, resource: mark.resource, enabled: true, source: 'proposed', note: '' })
      );
    }
    if (!born.length) return 0;
    const gone = new Set(spent.map((m) => m.id));
    const before = this.marks.slice();
    this._apply({
      label: 'adopt',
      forward: (d) => {
        d.marks = d.marks.filter((m) => !gone.has(m.id));
        d.gcps.push(...born);
      },
      backward: (d) => {
        const ids = new Set(born.map((g) => g.id));
        d.gcps = d.gcps.filter((g) => !ids.has(g.id));
        d.marks = before.slice();
      },
    });
    return born.length;
  }

  /**
   * Record a document-wide choice. Not an undo step; listeners still hear it.
   *
   * @param {Object} patch
   * @param {{authored?: boolean}} [o] authored false for a value the page worked out: saved, but
   *        leaves the document clean
   */
  setSettings(patch, o) {
    // Writing back what the document already says must not mark it dirty.
    if (Object.entries(patch).every(([key, value]) => same(this.settings[key], value))) return;
    this.settings = { ...this.settings, ...patch };
    if (o?.authored !== false) this.dirty = true;
    for (const fn of this.listeners) fn(this, 'settings');
  }

  /**
   * Record page values the document lacks, such as the epoch, without marking it dirty. A file
   * without the year cannot be reproduced.
   */
  adopt(patch) {
    for (const [key, value] of Object.entries(patch)) {
      if (value !== null && value !== undefined && this.settings[key] === null) this.settings[key] = value;
    }
  }

  undo() {
    const op = this.undoStack.pop();
    if (!op) return false;
    op.backward(this);
    this.redoStack.push(op);
    this._emit('undo');
    return true;
  }

  redo() {
    const op = this.redoStack.pop();
    if (!op) return false;
    op.forward(this);
    this.undoStack.push(op);
    this._emit('redo');
    return true;
  }

  get enabled() {
    return this.gcps.filter((g) => g.enabled);
  }

  byId(id) {
    return this.gcps.find((g) => g.id === id) || null;
  }

  hasHip(hip) {
    return this.gcps.some((g) => g.hip === hip);
  }

  /** The file that lands in data/examples. Kept flat and boring so a human can read a diff. */
  toJSON() {
    return {
      schema: SCHEMA,
      resource: this.resource,
      note: 'Control points matching engraved stars to Hipparcos numbers. Pixel coordinates are full resolution, origin at the top left of the image named in resource.',
      count: this.gcps.length,
      ...written(this.settings),
      ...(this.marks.length
        ? { marks: this.marks.map((m) => ({ id: m.id, resource: [round(m.resource[0]), round(m.resource[1])] })) }
        : {}),
      gcps: this.gcps.map((g) => ({
        id: g.id,
        hip: g.hip,
        resource: [round(g.resource[0]), round(g.resource[1])],
        enabled: g.enabled,
        source: g.source,
        note: g.note || undefined,
      })),
    };
  }
}

/**
 * A file from disk. Refuse an unknown version; version 2 carries no settings and all may be
 * absent.
 */
// Settings are scalars and flat records; compare one level deep, since key order varies.
function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
}

export function parseDocument(json) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.gcps)) throw new Error(t('studio.doc.not_points'));
  const schema = json.schema ?? SCHEMA;
  if (!READABLE.has(schema)) throw new Error(t('studio.doc.schema', { schema }));
  return json;
}

/** Every id already spoken for, so a freshly minted one cannot collide with the file's. */
function highestId(rows, shape) {
  let highest = 0;
  for (const row of rows) {
    const n = shape.exec(row.id);
    if (n) highest = Math.max(highest, Number(n[1]));
  }
  return highest;
}

/** The settings worth writing down, which is the ones somebody actually chose. */
function written(settings) {
  const out = {};
  for (const [key, value] of Object.entries(settings)) if (value !== null && value !== undefined) out[key] = value;
  return out;
}

function round(v) {
  // One decimal: clicks have no finer precision.
  return Math.round(v * 10) / 10;
}
