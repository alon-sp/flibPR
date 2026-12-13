import { SweepError } from './errors.js';
import { identity, isMatrix } from './matrix.js';
import { toPolycurve } from './curves.js';

/*
 * A region is either
 *   - a sweep region: a path plus an open profile, or
 *   - a path-only region: a closed path with no profile.
 *
 * Region properties (working names)
 *   id            string, optional. The operation receives it, or the index of the region when it is missing.
 *   path          polycurve description or Polycurve
 *   profile       polycurve description or Polycurve, optional for closed paths
 *   initialFrame  { x: [x, y], y: [x, y] }, optional, axes only. The origin is always the start of the path.
 *   transform     3 by 3 column-major matrix, relative to the shape
 */

const unit = (v, label) => {
  if (!Array.isArray(v) || v.length !== 2 || !Number.isFinite(v[0]) || !Number.isFinite(v[1])) {
    throw new SweepError(`${label} must be an array of two finite numbers.`);
  }
  const m = Math.hypot(v[0], v[1]);
  if (m < 1e-12) throw new SweepError(`${label} cannot have a length of zero.`);
  return [v[0] / m, v[1] / m];
};

export class Region {
  constructor(desc, index, where) {
    if (desc === null || typeof desc !== 'object') {
      throw new SweepError(`${where} must be an object.`);
    }
    this.index = index;
    this.id = desc.id === undefined || desc.id === null ? index : desc.id;
    this.transform = desc.transform === undefined ? identity() : desc.transform;
    if (!isMatrix(this.transform)) {
      throw new SweepError(`${where} transform must be an array of nine finite numbers (3 by 3, column-major).`);
    }
    if (desc.path === undefined) throw new SweepError(`${where} needs a path.`);
    this.path = toPolycurve(desc.path, `${where} path`);

    if (desc.profile === undefined || desc.profile === null) {
      if (!this.path.closed) {
        throw new SweepError(`${where} has an open path and no profile. A region without a profile needs a closed path.`);
      }
      this.profile = null;
      this.kind = 'path';
    } else {
      this.profile = toPolycurve(desc.profile, `${where} profile`);
      this.kind = 'sweep';
    }

    this.mirrored = false;
    if (desc.initialFrame !== undefined && desc.initialFrame !== null) {
      if (this.kind !== 'sweep') throw new SweepError(`${where} has an initialFrame but no profile.`);
      const x = unit(desc.initialFrame.x, `${where} initialFrame.x`);
      const y = unit(desc.initialFrame.y, `${where} initialFrame.y`);
      const t = this.path.startTangent();
      if (x[0] * t[0] + x[1] * t[1] < 1 - 1e-6) {
        throw new SweepError(`${where} initialFrame.x must point along the tangent of the path at its start.`);
      }
      if (Math.abs(x[0] * y[0] + x[1] * y[1]) > 1e-6) {
        throw new SweepError(`${where} initialFrame.x and initialFrame.y must be perpendicular.`);
      }
      // The normal is the tangent turned 90 degrees counterclockwise. A y axis on the other side mirrors the profile.
      this.mirrored = y[0] * -t[1] + y[1] * t[0] < 0;
    }
  }
}
