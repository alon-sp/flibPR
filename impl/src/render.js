import { SweepError } from './errors.js';
import { resolve } from './resolve.js';
import { identity, isMatrix } from './matrix.js';
import { Region } from './region.js';
import { Surface } from './surface.js';
import { makeView, rasterizeRegion } from './raster.js';

/*
 * Input
 *
 *   {
 *     canvas: { pixelWidth, pixelHeight, width, height, background? },
 *     shapes: [ shape, ... ]        // `shape` is accepted as a name for a single shape or an array
 *   }
 *
 *   shape  = { id?, transform?, stamps: [ stamp, ... ] }
 *   stamp  = { operation, regions: [ region, ... ], mask?: { regions: [ region, ... ], invert? } }
 *   region = see region.js
 *
 * All property names other than those of the design (canvas, shape, id, transform, regions, stamps, mask,
 * invert, path, profile) are working names.
 */

const DEFAULT_COLOR = [1, 1, 1, 0];

function number(value, label, positive = true) {
  if (typeof value !== 'number' || !Number.isFinite(value) || (positive && value <= 0)) {
    throw new SweepError(`${label} must be a ${positive ? 'positive ' : ''}finite number.`);
  }
  return value;
}

function checkColor(color, label) {
  if (
    !(Array.isArray(color) || ArrayBuffer.isView(color)) ||
    color.length !== 4 ||
    !Array.prototype.every.call(color, (v) => typeof v === 'number' && Number.isFinite(v))
  ) {
    throw new SweepError(`${label} must be an array of four finite numbers [r, g, b, a].`);
  }
  return [color[0], color[1], color[2], color[3]];
}

function evaluateCanvas(c) {
  if (c === null || typeof c !== 'object') throw new SweepError('The input needs a canvas object.');
  const pixelWidth = number(c.pixelWidth, 'canvas.pixelWidth');
  const pixelHeight = number(c.pixelHeight, 'canvas.pixelHeight');
  if (!Number.isInteger(pixelWidth) || !Number.isInteger(pixelHeight)) {
    throw new SweepError('canvas.pixelWidth and canvas.pixelHeight must be whole numbers.');
  }
  return {
    pixelWidth,
    pixelHeight,
    width: number(c.width, 'canvas.width'),
    height: number(c.height, 'canvas.height'),
    background: c.background === undefined ? DEFAULT_COLOR : checkColor(c.background, 'canvas.background'),
  };
}

function evaluateRegions(list, where) {
  if (!Array.isArray(list) || list.length === 0) {
    throw new SweepError(`${where} needs a list with at least one region.`);
  }
  return list.map((desc, i) => new Region(desc, i, `${where}[${i}]`));
}

function evaluateShape(desc, index) {
  const where = `shapes[${index}]`;
  if (desc === null || typeof desc !== 'object') throw new SweepError(`${where} must be an object.`);
  const transform = desc.transform === undefined ? identity() : desc.transform;
  if (!isMatrix(transform)) {
    throw new SweepError(`${where}.transform must be an array of nine finite numbers (3 by 3, column-major).`);
  }
  if (!Array.isArray(desc.stamps) || desc.stamps.length === 0) {
    throw new SweepError(`${where} needs a stamps list with at least one stamp.`);
  }
  const stamps = desc.stamps.map((s, k) => {
    const sw = `${where}.stamps[${k}]`;
    if (s === null || typeof s !== 'object') throw new SweepError(`${sw} must be an object.`);
    if (typeof s.operation !== 'function') throw new SweepError(`${sw}.operation must be a function (f, p, c, id) that returns [r, g, b, a].`);
    const regions = evaluateRegions(s.regions, `${sw}.regions`);
    let mask = null;
    if (s.mask !== undefined && s.mask !== null) {
      mask = {
        regions: evaluateRegions(s.mask.regions, `${sw}.mask.regions`),
        invert: Boolean(s.mask.invert),
      };
    }
    return { operation: s.operation, regions, mask };
  });
  return { id: desc.id === undefined ? `shape-${index}` : desc.id, transform, stamps };
}

/**
 * Resolves callable values and checks the input without a canvas.
 * Returns { canvas, shapes } with plain checked objects.
 */
export function evaluate(input) {
  if (input === null || typeof input !== 'object') throw new SweepError('The input must be an object with a canvas and shapes.');
  const plain = resolve(input);
  const canvas = evaluateCanvas(plain.canvas);
  let shapes = plain.shapes !== undefined ? plain.shapes : plain.shape;
  if (shapes === undefined) throw new SweepError('The input needs shapes (an array of shapes).');
  if (!Array.isArray(shapes)) shapes = [shapes];
  return { canvas, shapes: shapes.map(evaluateShape) };
}

/**
 * Draws the input and returns a Surface.
 *
 * options
 *   supersample  subpixels per side used to measure how much of a pixel is inside a region (default 4)
 *   quality      mesh step as a fraction of the smaller pixel side (default 0.5)
 *   maxSamples   limit on mesh vertices per region (default 6 million)
 */
export function render(input, options = {}) {
  const opts = {
    supersample: options.supersample ?? 4,
    quality: options.quality ?? 0.5,
    maxSamples: options.maxSamples ?? 6e6,
  };
  if (!Number.isInteger(opts.supersample) || opts.supersample < 1) {
    throw new SweepError('options.supersample must be a whole number of at least 1.');
  }
  if (!(opts.quality > 0)) throw new SweepError('options.quality must be greater than zero.');

  const model = evaluate(input);
  const view = makeView(model.canvas);
  const surface = new Surface(view.pw, view.ph, model.canvas.background);
  const data = surface.data;

  for (const shape of model.shapes) {
    for (const stamp of shape.stamps) {
      // Union of the mask regions, if there is a mask.
      let maskUnion = null;
      if (stamp.mask) {
        maskUnion = new Uint8Array(view.pw * view.ph);
        for (const region of stamp.mask.regions) {
          const r = rasterizeRegion(region, shape.transform, view, opts);
          for (let i = 0; i < maskUnion.length; i++) if (r.inside[i]) maskUnion[i] = 1;
        }
      }
      const invert = stamp.mask ? stamp.mask.invert : false;

      for (const region of stamp.regions) {
        const r = rasterizeRegion(region, shape.transform, view, opts);
        const count = view.pw * view.ph;
        for (let i = 0; i < count; i++) {
          if (!r.inside[i]) continue;
          if (maskUnion !== null) {
            const inMask = maskUnion[i] === 1;
            if (invert ? !inMask : inMask) continue;
          }
          const o = i * 4;
          const current = [data[o], data[o + 1], data[o + 2], data[o + 3]];
          const fv = r.f ? r.f[i] : NaN;
          const pv = r.p ? r.p[i] : NaN;
          const out = stamp.operation(fv, pv, current, region.id);
          if (
            !(Array.isArray(out) || ArrayBuffer.isView(out)) ||
            out.length !== 4 ||
            !(Number.isFinite(out[0]) && Number.isFinite(out[1]) && Number.isFinite(out[2]) && Number.isFinite(out[3]))
          ) {
            throw new SweepError(
              `The operation of shape ${shape.id} returned ${JSON.stringify(out)} for pixel ${i % view.pw}, ${Math.floor(i / view.pw)}. It must return an array of four finite numbers.`,
            );
          }
          data[o] = out[0];
          data[o + 1] = out[1];
          data[o + 2] = out[2];
          data[o + 3] = out[3];
        }
      }
    }
  }
  return surface;
}
