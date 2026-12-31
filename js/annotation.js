/** annotation.js - control points as a IIIF Georeference Annotation, in and out. */

import { generateAnnotation, parseAnnotation } from '../vendor/js/cc-annotation.js';
import { wrap180 } from './projections.js';
import { EQUATORIAL, ECLIPTIC } from './sky-frame.js';

// The extension's transformation types. The gaitu model is not one, so write a transformation
// block only when one of these is selected, never the nearest one.
const WRITABLE_TRANSFORMS = new Set(['helmert', 'polynomial1', 'polynomial2', 'polynomial3', 'thinPlateSpline']);

const POLYNOMIAL_ORDER = { polynomial1: 1, polynomial2: 2, polynomial3: 3 };

/**
 * The georeferenced map an annotation is generated from. Its geo side is RA and Dec as lon and lat,
 * which the extension cannot say; nor can it say chirality, so write that in celestialBlock.
 *
 * @param {Object} o
 * @param {Object} o.chart the record from chart-source.js
 * @param {string} o.service the image's own identifier, which the file is addressed by
 * @param {{resource: number[], sky: number[]}[]} o.points from resolveForWarp
 * @param {number[][]} [o.mask] the part of the image that is the chart, in image pixels
 * @param {string} [o.transformation] the selected row's id
 */
export function georeferencedMap({ chart, service, points, mask, transformation }) {
  const map = {
    '@context': 'https://schemas.allmaps.org/map/2/context.json',
    type: 'GeoreferencedMap',
    resource: {
      id: service,
      type: chart.kind === 'iiif' ? 'ImageService3' : 'Canvas',
      width: chart.size[0],
      height: chart.size[1],
    },
    gcps: points.map((p) => ({
      resource: [round(p.resource[0]), round(p.resource[1])],
      // Write the chart's frame (about its own pole), never plain RA and Dec for an ecliptic chart.
      // fromAnnotation reads it back the same way.
      geo: [round(wrap180((p.frameSky || p.sky)[0]), 6), round((p.frameSky || p.sky)[1], 6)],
    })),
    resourceMask: (mask && mask.length >= 3 ? mask : rectangleMask(chart.size)).map((c) => [round(c[0]), round(c[1])]),
  };
  if (WRITABLE_TRANSFORMS.has(transformation)) {
    const order = POLYNOMIAL_ORDER[transformation];
    map.transformation = order === undefined ? { type: transformation } : { type: 'polynomial', options: { order } };
  }
  return map;
}

/** The whole sheet, for a chart that has said nothing about which part of it is the chart. */
export function rectangleMask([width, height]) {
  return [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ];
}

// Kept outside the extension's context, so strict JSON-LD readers drop it. Put nothing here that
// the extension has a field for.
const CELESTIAL = 'celestial';

/**
 * Facts the extension cannot hold: epoch (Julian year of the sky), frame (the pole the geo side is
 * about) and chirality (the face of the sphere). Leave out an invalid value.
 */
function celestialBlock(o) {
  if (!o) return null;
  const out = {};
  if (Number.isFinite(o.epoch)) out.epoch = o.epoch;
  if (o.frame === EQUATORIAL || o.frame === ECLIPTIC) out.frame = o.frame;
  if (o.chirality === 1 || o.chirality === -1) out.chirality = o.chirality;
  return Object.keys(out).length ? out : null;
}

/**
 * A Web Annotation, ready to be written out or handed to another viewer.
 *
 * @param {Object} map as georeferencedMap returns it
 * @param {{epoch?: number, frame?: string, chirality?: number}} [celestial] the facts the
 *        extension cannot hold, written beside it under a key of this project's own
 */
export function toAnnotation(map, celestial) {
  const annotation = generateAnnotation(map);
  const block = celestialBlock(celestial);
  return block ? { ...annotation, [CELESTIAL]: block } : annotation;
}

/**
 * Read control points from an annotation. Resolve each position against a catalogue: the file has
 * no star identity. A foreign file gives null `celestial`.
 *
 * @returns {{resource: Object, gcps: {resource: number[], sky: number[]}[],
 *           transformation: (string|null), celestial: (Object|null)}}
 */
export function fromAnnotation(json) {
  const parsed = parseAnnotation(json);
  const map = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!map || !Array.isArray(map.gcps)) throw new Error('the file carries no control points');
  return {
    resource: map.resource || null,
    mask: map.resourceMask || null,
    transformation: map.transformation ? map.transformation.type : null,
    celestial: celestialOf(json),
    gcps: map.gcps.map((g) => ({ resource: [g.resource[0], g.resource[1]], sky: [g.geo[0], g.geo[1]] })),
  };
}

// The block may sit one level down in items. Validate it through celestialBlock, since the file
// comes from disk.
function celestialOf(json) {
  if (!json || typeof json !== 'object') return null;
  const carrier = Array.isArray(json.items) && json.items.length ? json.items[0] : json;
  return celestialBlock(json[CELESTIAL]) || celestialBlock(carrier?.[CELESTIAL]);
}

/** Whether a parsed file looks like a Georeference Annotation. */
export function looksLikeAnnotation(json) {
  if (!json || typeof json !== 'object') return false;
  if (json.type === 'Annotation' || json.type === 'AnnotationPage') return true;
  return json.type === 'GeoreferencedMap';
}

function round(value, places = 1) {
  const factor = Math.pow(10, places);
  return Math.round(value * factor) / factor;
}
