import { SweepError } from './errors.js';

/*
 * Transforms are 3 by 3 matrices written as arrays of nine numbers in
 * column-major order, like the transform of HTML.
 *
 *   [a, b, 0, c, d, 0, e, f, 1]   is the same as   matrix(a, b, c, d, e, f)
 *
 * A point (x, y) is the column (x, y, 1), so it maps to
 * (a x + c y + e, b x + d y + f).
 */

export const identity = () => [1, 0, 0, 0, 1, 0, 0, 0, 1];

export const translate = (tx, ty) => [1, 0, 0, 0, 1, 0, tx, ty, 1];

/** Rotation about the origin, counterclockwise in the cartesian plane, angle in radians. */
export const rotate = (angle) => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c, s, 0, -s, c, 0, 0, 0, 1];
};

export const scale = (sx, sy = sx) => [sx, 0, 0, 0, sy, 0, 0, 0, 1];

/** Returns the matrix that applies m1 first and m2 second, which is the product m2 times m1. */
export function multiply(m2, m1) {
  const out = new Array(9);
  for (let c = 0; c < 3; c++) {
    for (let r = 0; r < 3; r++) {
      out[r + 3 * c] =
        m2[r] * m1[3 * c] + m2[r + 3] * m1[1 + 3 * c] + m2[r + 6] * m1[2 + 3 * c];
    }
  }
  return out;
}

/** Returns the inverse matrix. Throws when the matrix cannot be inverted. */
export function invert(m) {
  // Row-major view of the column-major array.
  const a = m[0], b = m[3], c = m[6];
  const d = m[1], e = m[4], f = m[7];
  const g = m[2], h = m[5], i = m[8];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-300) {
    throw new SweepError('The transform matrix cannot be inverted.');
  }
  const k = 1 / det;
  const i00 = (e * i - f * h) * k, i01 = (c * h - b * i) * k, i02 = (b * f - c * e) * k;
  const i10 = (f * g - d * i) * k, i11 = (a * i - c * g) * k, i12 = (c * d - a * f) * k;
  const i20 = (d * h - e * g) * k, i21 = (b * g - a * h) * k, i22 = (a * e - b * d) * k;
  return [i00, i10, i20, i01, i11, i21, i02, i12, i22];
}

/** Returns the point [x, y] that the matrix maps (x, y) to. */
export function apply(m, x, y) {
  return [m[0] * x + m[3] * y + m[6], m[1] * x + m[4] * y + m[7]];
}

/** True when the value is an array of nine finite numbers. */
export function isMatrix(m) {
  return (
    (Array.isArray(m) || ArrayBuffer.isView(m)) &&
    m.length === 9 &&
    Array.prototype.every.call(m, (v) => typeof v === 'number' && Number.isFinite(v))
  );
}

/** Largest scale factor that the 2 by 2 part of the matrix applies to any direction. */
export function maxScale(m) {
  const a = m[0], b = m[1], c = m[3], d = m[4];
  const p = a * a + b * b + c * c + d * d;
  const det = a * d - b * c;
  const disc = Math.sqrt(Math.max(0, p * p - 4 * det * det));
  return Math.sqrt(Math.max(0, (p + disc) / 2));
}
