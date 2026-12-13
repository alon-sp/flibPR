import { SweepError } from './errors.js';

/*
 * Polycurves.
 *
 * A polycurve is an ordered list of segments, and it is open or closed.
 * Segment types
 *
 *   line      { type: 'line', from: [x, y], to: [x, y] }
 *   vector    { type: 'vector', delta: [dx, dy] }
 *   bezier    { type: 'bezier', p0, p1, p2, p3 }                 cubic Bezier
 *   hermite   { type: 'hermite', p0, p1, m0, m1 }                cubic Hermite, m0 and m1 are tangents
 *   arc       { type: 'arc', center: [x, y], radius, startAngle, sweep }   sweep is signed, radians
 *
 * A segment describes its own shape and does not decide where it sits. Every
 * segment after the first is translated so that its first point meets the end
 * of the previous segment, so only the first segment fixes where the curve is.
 * A first segment with no position of its own, such as a vector, starts at the
 * origin of the space it is written in.
 */

const TINY = 1e-12;

const isPoint = (p) =>
  (Array.isArray(p) || ArrayBuffer.isView(p)) &&
  p.length === 2 &&
  Number.isFinite(p[0]) &&
  Number.isFinite(p[1]);

function point(p, label) {
  if (!isPoint(p)) throw new SweepError(`${label} must be an array of two finite numbers.`);
  return [p[0], p[1]];
}

/* ---------------------------------------------------------------- segments */

class LineSegment {
  constructor(p0, p1) {
    this.p0 = p0;
    this.p1 = p1;
    this.length = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    this.start = p0;
    this.end = p1;
  }
  translated(dx, dy) {
    return new LineSegment([this.p0[0] + dx, this.p0[1] + dy], [this.p1[0] + dx, this.p1[1] + dy]);
  }
  pointAt(s) {
    const t = this.length > 0 ? s / this.length : 0;
    return [this.p0[0] + (this.p1[0] - this.p0[0]) * t, this.p0[1] + (this.p1[1] - this.p0[1]) * t];
  }
  tangentAt() {
    if (this.length <= 0) return null;
    return [(this.p1[0] - this.p0[0]) / this.length, (this.p1[1] - this.p0[1]) / this.length];
  }
  velocityAtStart() {
    return [this.p1[0] - this.p0[0], this.p1[1] - this.p0[1]];
  }
  accelerationAtStart() {
    return [0, 0];
  }
}

class ArcSegment {
  constructor(center, radius, startAngle, sweep) {
    this.center = center;
    this.radius = radius;
    this.startAngle = startAngle;
    this.sweep = sweep;
    this.length = Math.abs(radius * sweep);
    this.start = this.pointAt(0);
    this.end = this.pointAt(this.length);
  }
  translated(dx, dy) {
    return new ArcSegment([this.center[0] + dx, this.center[1] + dy], this.radius, this.startAngle, this.sweep);
  }
  angleAt(s) {
    return this.startAngle + (this.length > 0 ? this.sweep * (s / this.length) : 0);
  }
  pointAt(s) {
    const a = this.angleAt(s);
    return [this.center[0] + this.radius * Math.cos(a), this.center[1] + this.radius * Math.sin(a)];
  }
  tangentAt(s) {
    if (this.length <= 0) return null;
    const a = this.angleAt(s);
    const k = this.sweep >= 0 ? 1 : -1;
    return [-Math.sin(a) * k, Math.cos(a) * k];
  }
  velocityAtStart() {
    const a = this.startAngle;
    return [-this.radius * this.sweep * Math.sin(a), this.radius * this.sweep * Math.cos(a)];
  }
  accelerationAtStart() {
    const a = this.startAngle;
    const k = -this.radius * this.sweep * this.sweep;
    return [k * Math.cos(a), k * Math.sin(a)];
  }
}

const TABLE_INTERVALS = 160;

/** Cubic Bezier or cubic Hermite, both written as a parametric curve on t from 0 to 1. */
class CubicSegment {
  constructor(kind, a, b, c, d, table) {
    this.kind = kind; // 'bezier' uses (p0, p1, p2, p3), 'hermite' uses (p0, p1, m0, m1)
    this.a = a;
    this.b = b;
    this.c = c;
    this.d = d;
    this.start = this.pos(0);
    this.end = this.pos(1);
    this.table = table || this.buildTable();
    this.length = this.table[this.table.length - 1];
  }
  translated(dx, dy) {
    const move = (p) => [p[0] + dx, p[1] + dy];
    if (this.kind === 'bezier') {
      return new CubicSegment('bezier', move(this.a), move(this.b), move(this.c), move(this.d), this.table);
    }
    // Hermite tangents are directions, so only the two points move.
    return new CubicSegment('hermite', move(this.a), move(this.b), this.c, this.d, this.table);
  }
  pos(t) {
    if (this.kind === 'bezier') {
      const u = 1 - t;
      const w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
      return [
        w0 * this.a[0] + w1 * this.b[0] + w2 * this.c[0] + w3 * this.d[0],
        w0 * this.a[1] + w1 * this.b[1] + w2 * this.c[1] + w3 * this.d[1],
      ];
    }
    const t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
    return [
      h00 * this.a[0] + h10 * this.c[0] + h01 * this.b[0] + h11 * this.d[0],
      h00 * this.a[1] + h10 * this.c[1] + h01 * this.b[1] + h11 * this.d[1],
    ];
  }
  vel(t) {
    if (this.kind === 'bezier') {
      const u = 1 - t;
      const w0 = 3 * u * u, w1 = 6 * u * t, w2 = 3 * t * t;
      return [
        w0 * (this.b[0] - this.a[0]) + w1 * (this.c[0] - this.b[0]) + w2 * (this.d[0] - this.c[0]),
        w0 * (this.b[1] - this.a[1]) + w1 * (this.c[1] - this.b[1]) + w2 * (this.d[1] - this.c[1]),
      ];
    }
    const t2 = t * t;
    const h00 = 6 * t2 - 6 * t, h10 = 3 * t2 - 4 * t + 1, h01 = -6 * t2 + 6 * t, h11 = 3 * t2 - 2 * t;
    return [
      h00 * this.a[0] + h10 * this.c[0] + h01 * this.b[0] + h11 * this.d[0],
      h00 * this.a[1] + h10 * this.c[1] + h01 * this.b[1] + h11 * this.d[1],
    ];
  }
  speed(t) {
    const v = this.vel(t);
    return Math.hypot(v[0], v[1]);
  }
  buildTable() {
    const n = TABLE_INTERVALS;
    const table = new Float64Array(n + 1);
    const dt = 1 / n;
    for (let i = 0; i < n; i++) {
      const t0 = i * dt;
      const t1 = t0 + dt;
      const piece = (dt / 6) * (this.speed(t0) + 4 * this.speed(t0 + dt / 2) + this.speed(t1));
      table[i + 1] = table[i] + piece;
    }
    return table;
  }
  /** Parameter t at arc length s along the segment. */
  tAt(s) {
    const table = this.table;
    const total = table[table.length - 1];
    if (s <= 0) return 0;
    if (s >= total) return 1;
    let lo = 0, hi = table.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (table[mid] <= s) lo = mid;
      else hi = mid;
    }
    const span = table[hi] - table[lo];
    const frac = span > 0 ? (s - table[lo]) / span : 0;
    return (lo + frac) / TABLE_INTERVALS;
  }
  pointAt(s) {
    return this.pos(this.tAt(s));
  }
  tangentAt(s) {
    if (this.length <= 0) return null;
    const t = this.tAt(s);
    const v = this.vel(t);
    const speed = Math.hypot(v[0], v[1]);
    if (speed > 1e-9) return [v[0] / speed, v[1] / speed];
    // Zero velocity, for example a cusp. Use the direction of a short step instead.
    const e = Math.max(this.length * 1e-4, 1e-9);
    const forward = s + e <= this.length;
    const p0 = this.pointAt(forward ? s : s - e);
    const p1 = this.pointAt(forward ? s + e : s);
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
    const m = Math.hypot(dx, dy);
    return m > 0 ? [dx / m, dy / m] : null;
  }
  velocityAtStart() {
    return this.vel(0);
  }
  accelerationAtStart() {
    if (this.kind === 'bezier') {
      return [
        6 * (this.c[0] - 2 * this.b[0] + this.a[0]),
        6 * (this.c[1] - 2 * this.b[1] + this.a[1]),
      ];
    }
    return [
      -6 * this.a[0] - 4 * this.c[0] + 6 * this.b[0] - 2 * this.d[0],
      -6 * this.a[1] - 4 * this.c[1] + 6 * this.b[1] - 2 * this.d[1],
    ];
  }
}

function createSegment(desc, index) {
  const where = `Segment ${index}`;
  if (desc === null || typeof desc !== 'object') {
    throw new SweepError(`${where} must be an object with a type.`);
  }
  switch (desc.type) {
    case 'line': {
      const from = desc.from === undefined ? [0, 0] : point(desc.from, `${where} from`);
      const to = point(desc.to, `${where} to`);
      return new LineSegment(from, to);
    }
    case 'vector': {
      const delta = point(desc.delta, `${where} delta`);
      return new LineSegment([0, 0], delta);
    }
    case 'bezier':
      return new CubicSegment(
        'bezier',
        point(desc.p0, `${where} p0`),
        point(desc.p1, `${where} p1`),
        point(desc.p2, `${where} p2`),
        point(desc.p3, `${where} p3`),
      );
    case 'hermite':
      return new CubicSegment(
        'hermite',
        point(desc.p0, `${where} p0`),
        point(desc.p1, `${where} p1`),
        point(desc.m0, `${where} m0`),
        point(desc.m1, `${where} m1`),
      );
    case 'arc': {
      const center = desc.center === undefined ? [0, 0] : point(desc.center, `${where} center`);
      if (!Number.isFinite(desc.radius) || desc.radius < 0) {
        throw new SweepError(`${where} radius must be a number that is not negative.`);
      }
      if (!Number.isFinite(desc.sweep)) throw new SweepError(`${where} sweep must be a number.`);
      const startAngle = desc.startAngle === undefined ? 0 : desc.startAngle;
      if (!Number.isFinite(startAngle)) throw new SweepError(`${where} startAngle must be a number.`);
      return new ArcSegment(center, desc.radius, startAngle, desc.sweep);
    }
    default:
      throw new SweepError(
        `${where} has an unknown type ${JSON.stringify(desc.type)}. Use line, vector, bezier, hermite or arc.`,
      );
  }
}

/* --------------------------------------------------------------- polycurve */

export class Polycurve {
  /**
   * @param {{closed?: boolean, segments: object[]} | object[]} desc
   */
  constructor(desc) {
    const source = Array.isArray(desc) ? { segments: desc } : desc;
    if (source === null || typeof source !== 'object' || !Array.isArray(source.segments)) {
      throw new SweepError('A polycurve must be an object with a segments array.');
    }
    if (source.segments.length === 0) throw new SweepError('A polycurve needs at least one segment.');

    const placed = [];
    let previousEnd = null;
    source.segments.forEach((segDesc, index) => {
      let seg = createSegment(segDesc, index);
      if (previousEnd !== null) {
        seg = seg.translated(previousEnd[0] - seg.start[0], previousEnd[1] - seg.start[1]);
      }
      placed.push(seg);
      previousEnd = seg.end;
    });

    this.closed = Boolean(source.closed);
    this.all = placed;
    // Segments without length take no part in distances.
    this.segments = placed.filter((s) => s.length > TINY);
    if (this.segments.length === 0) throw new SweepError('A polycurve cannot have a length of zero.');

    this.starts = new Float64Array(this.segments.length);
    let total = 0;
    this.segments.forEach((seg, i) => {
      this.starts[i] = total;
      total += seg.length;
    });
    this.length = total;
    this.start = placed[0].start;
    this.end = placed[placed.length - 1].end;

    if (this.closed) {
      const gap = Math.hypot(this.end[0] - this.start[0], this.end[1] - this.start[1]);
      if (gap > 1e-6 * Math.max(1, this.length)) {
        throw new SweepError(
          `A closed polycurve must end where it starts, but the end is ${gap} away from the start.`,
        );
      }
    }
  }

  /** Index of the segment that contains distance s, and the distance inside it. A corner belongs to the later segment. */
  locate(s) {
    const L = this.length;
    const d = s <= 0 ? 0 : s >= L ? L : s;
    let lo = 0, hi = this.segments.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.starts[mid] <= d) lo = mid;
      else hi = mid - 1;
    }
    const seg = this.segments[lo];
    const local = Math.min(seg.length, Math.max(0, d - this.starts[lo]));
    return { index: lo, seg, local };
  }

  pointAt(s) {
    const { seg, local } = this.locate(s);
    return seg.pointAt(local);
  }

  /** Unit tangent at distance s. */
  tangentAt(s) {
    const { seg, local } = this.locate(s);
    return seg.tangentAt(local) || this.startTangent();
  }

  /**
   * Unit tangent at the start. It comes from the velocity at the start, then
   * from the acceleration at the start, and when both are zero the positive x axis is used.
   */
  startTangent() {
    const first = this.segments[0];
    for (const v of [first.velocityAtStart(), first.accelerationAtStart()]) {
      const m = Math.hypot(v[0], v[1]);
      if (m > 1e-12) return [v[0] / m, v[1] / m];
    }
    return [1, 0];
  }

  /** Flat array [x0, y0, x1, y1, ...] of a polyline with steps no longer than maxStep. */
  toPolyline(maxStep) {
    const out = [];
    this.segments.forEach((seg, k) => {
      const n = Math.max(1, Math.ceil(seg.length / maxStep));
      for (let j = k === 0 ? 0 : 1; j <= n; j++) {
        const p = j === n ? seg.pointAt(seg.length) : seg.pointAt((seg.length * j) / n);
        out.push(p[0], p[1]);
      }
    });
    return out;
  }
}

/** Returns the argument when it is already a polycurve, and builds one otherwise. */
export function toPolycurve(value, label) {
  if (value instanceof Polycurve) return value;
  try {
    return new Polycurve(value);
  } catch (error) {
    if (error instanceof SweepError) throw new SweepError(`${label}. ${error.message}`);
    throw error;
  }
}

/* ----------------------------------------------------- optional shorthands */

export const line = (from, to) => ({ type: 'line', from, to });
export const vector = (dx, dy) => ({ type: 'vector', delta: [dx, dy] });
export const bezier = (p0, p1, p2, p3) => ({ type: 'bezier', p0, p1, p2, p3 });
export const hermite = (p0, p1, m0, m1) => ({ type: 'hermite', p0, p1, m0, m1 });
export const arc = (center, radius, startAngle, sweep) => ({ type: 'arc', center, radius, startAngle, sweep });

/** Open polycurve through the points. */
export function polyline(points) {
  const segments = [];
  for (let i = 0; i + 1 < points.length; i++) segments.push(line(points[i], points[i + 1]));
  return { closed: false, segments };
}

/** Closed polycurve through the points. */
export function polygon(points) {
  const segments = [];
  for (let i = 0; i < points.length; i++) segments.push(line(points[i], points[(i + 1) % points.length]));
  return { closed: true, segments };
}

/** Closed counterclockwise circle, starting at angle 0. */
export function circle(radius, center = [0, 0]) {
  return { closed: true, segments: [arc(center, radius, 0, 2 * Math.PI)] };
}

/** Closed counterclockwise rectangle with its lower left corner at (x, y). */
export function rectangle(x, y, width, height) {
  return polygon([[x, y], [x + width, y], [x + width, y + height], [x, y + height]]);
}
