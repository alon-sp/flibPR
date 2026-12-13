import { SweepError } from './errors.js';
import { multiply, maxScale } from './matrix.js';

/*
 * Turns one region into per-pixel results.
 *
 *   inside  Uint8Array, 1 where at least half of the pixel area is inside the region
 *   f, p    Float32Array with the pair of the point nearest to the pixel center (NaN for path-only regions)
 *
 * The plane is laid over the canvas, so a plane point (x, y) lands at pixel coordinates
 *   px = (x + W/2) * pw / W      py = (H/2 - y) * ph / H
 * where pixel (i, j) covers px in [i, i+1) and py in [j, j+1).
 */

export function makeView(canvas) {
  return {
    pw: canvas.pixelWidth,
    ph: canvas.pixelHeight,
    W: canvas.width,
    H: canvas.height,
    sx: canvas.pixelWidth / canvas.width,
    sy: canvas.pixelHeight / canvas.height,
    // Smaller side of a pixel in plane units.
    h: Math.min(canvas.width / canvas.pixelWidth, canvas.height / canvas.pixelHeight),
  };
}

function toPixel(view, wx, wy) {
  return [(wx + view.W / 2) * view.sx, (view.H / 2 - wy) * view.sy];
}

/* ------------------------------------------------------------ sweep mesh */

/** Samples of the profile as arrays of arc length f and offsets u, v, with corners kept. */
function profileSamples(profile, step) {
  const F = [], U = [], V = [];
  profile.segments.forEach((seg, k) => {
    const n = Math.max(1, Math.ceil(seg.length / step));
    for (let j = k === 0 ? 0 : 1; j <= n; j++) {
      const s = (seg.length * j) / n;
      const pt = seg.pointAt(s);
      F.push(profile.starts[k] + s);
      U.push(pt[0]);
      V.push(pt[1]);
    }
  });
  return { F, U, V, count: F.length };
}

/**
 * Calls tri(ax, ay, fa, pa, bx, by, fb, pb, cx, cy, fc, pc) for every triangle of the sweep surface.
 * Vertices are in pixel coordinates.
 */
function visitSweepTriangles(region, M, view, step, tri) {
  const { path, profile } = region;
  const prof = profileSamples(profile, step);
  const nf = prof.count;
  const side = region.mirrored ? -1 : 1;
  let prev = new Float64Array(nf * 2);
  let cur = new Float64Array(nf * 2);

  const fillRow = (target, px, py, tx, ty) => {
    // Normal is the tangent turned 90 degrees counterclockwise, or clockwise when mirrored.
    const nx = -ty * side, ny = tx * side;
    for (let i = 0; i < nf; i++) {
      const lx = px + prof.U[i] * tx + prof.V[i] * nx;
      const ly = py + prof.U[i] * ty + prof.V[i] * ny;
      const wx = M[0] * lx + M[3] * ly + M[6];
      const wy = M[1] * lx + M[4] * ly + M[7];
      target[2 * i] = (wx + view.W / 2) * view.sx;
      target[2 * i + 1] = (view.H / 2 - wy) * view.sy;
    }
  };

  const fallback = path.startTangent();
  path.segments.forEach((seg, k) => {
    const rows = Math.max(1, Math.ceil(seg.length / step));
    for (let r = 0; r <= rows; r++) {
      const s = (seg.length * r) / rows;
      const pt = seg.pointAt(s);
      const t = seg.tangentAt(s) || fallback;
      const p = path.starts[k] + s;
      fillRow(cur, pt[0], pt[1], t[0], t[1]);
      if (r > 0) {
        const p0 = path.starts[k] + (seg.length * (r - 1)) / rows;
        for (let i = 0; i + 1 < nf; i++) {
          const ax = prev[2 * i], ay = prev[2 * i + 1];
          const bx = prev[2 * i + 2], by = prev[2 * i + 3];
          const cx = cur[2 * i], cy = cur[2 * i + 1];
          const dx = cur[2 * i + 2], dy = cur[2 * i + 3];
          tri(ax, ay, prof.F[i], p0, bx, by, prof.F[i + 1], p0, cx, cy, prof.F[i], p, view);
          tri(bx, by, prof.F[i + 1], p0, dx, dy, prof.F[i + 1], p, cx, cy, prof.F[i], p, view);
        }
      }
      const tmp = prev;
      prev = cur;
      cur = tmp;
    }
  });
}

/* ------------------------------------------------------- triangle filling */

function closestBary(px, py, ax, ay, bx, by, cx, cy) {
  // Closest point on the triangle to (px, py), returned as barycentric weights and squared distance.
  const abx = bx - ax, aby = by - ay, acx = cx - ax, acy = cy - ay;
  const apx = px - ax, apy = py - ay;
  const d1 = abx * apx + aby * apy, d2 = acx * apx + acy * apy;
  if (d1 <= 0 && d2 <= 0) return [1, 0, 0, apx * apx + apy * apy];
  const bpx = px - bx, bpy = py - by;
  const d3 = abx * bpx + aby * bpy, d4 = acx * bpx + acy * bpy;
  if (d3 >= 0 && d4 <= d3) return [0, 1, 0, bpx * bpx + bpy * bpy];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    const qx = ax + v * abx - px, qy = ay + v * aby - py;
    return [1 - v, v, 0, qx * qx + qy * qy];
  }
  const cpx = px - cx, cpy = py - cy;
  const d5 = abx * cpx + aby * cpy, d6 = acx * cpx + acy * cpy;
  if (d6 >= 0 && d5 <= d6) return [0, 0, 1, cpx * cpx + cpy * cpy];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    const qx = ax + w * acx - px, qy = ay + w * acy - py;
    return [1 - w, 0, w, qx * qx + qy * qy];
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    const qx = bx + w * (cx - bx) - px, qy = by + w * (cy - by) - py;
    return [0, 1 - w, w, qx * qx + qy * qy];
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom, w = vc * denom;
  const qx = ax + abx * v + acx * w - px, qy = ay + aby * v + acy * w - py;
  return [1 - v - w, v, w, qx * qx + qy * qy];
}

/** Marks the subpixels whose centers lie inside the triangle. */
function markTriangle(sub, stride, rowsTotal, SS, ax, ay, bx, by, cx, cy) {
  const minY = Math.min(ay, by, cy), maxY = Math.max(ay, by, cy);
  let r0 = Math.ceil(minY * SS - 0.5);
  let r1 = Math.ceil(maxY * SS - 0.5) - 1;
  if (r0 < 0) r0 = 0;
  if (r1 > rowsTotal - 1) r1 = rowsTotal - 1;
  const xs = [ax, bx, cx], ys = [ay, by, cy];
  for (let r = r0; r <= r1; r++) {
    const y = (r + 0.5) / SS;
    let xa = Infinity, xb = -Infinity;
    for (let e = 0; e < 3; e++) {
      const x0 = xs[e], y0 = ys[e];
      const x1 = xs[(e + 1) % 3], y1 = ys[(e + 1) % 3];
      if ((y0 <= y && y < y1) || (y1 <= y && y < y0)) {
        const x = x0 + ((y - y0) * (x1 - x0)) / (y1 - y0);
        if (x < xa) xa = x;
        if (x > xb) xb = x;
      }
    }
    if (xa > xb) continue;
    let c0 = Math.ceil(xa * SS - 0.5);
    let c1 = Math.ceil(xb * SS - 0.5) - 1;
    if (c0 < 0) c0 = 0;
    if (c1 > stride - 1) c1 = stride - 1;
    const base = r * stride;
    for (let c = c0; c <= c1; c++) sub[base + c] = 1;
  }
}

function insideFromSub(sub, view, SS) {
  const { pw, ph } = view;
  const stride = pw * SS;
  const inside = new Uint8Array(pw * ph);
  const need = (SS * SS) / 2;
  for (let j = 0; j < ph; j++) {
    for (let i = 0; i < pw; i++) {
      let count = 0;
      for (let sy = 0; sy < SS; sy++) {
        const base = (j * SS + sy) * stride + i * SS;
        for (let sx = 0; sx < SS; sx++) count += sub[base + sx];
      }
      if (count >= need && count > 0) inside[j * pw + i] = 1;
    }
  }
  return inside;
}

/* --------------------------------------------------------------- the API */

/**
 * @param region      Region from region.js
 * @param shapeMatrix 3 by 3 matrix of the containing shape
 * @param view        from makeView
 * @param options     { supersample, quality, maxSamples }
 */
export function rasterizeRegion(region, shapeMatrix, view, options) {
  const SS = options.supersample;
  const M = multiply(shapeMatrix, region.transform);
  const scale = maxScale(M);
  if (!(scale > 0)) throw new SweepError(`Region ${region.id} has a transform that collapses it.`);
  let step = (options.quality * view.h) / scale;

  const { pw, ph } = view;
  const stride = pw * SS;
  const rowsTotal = ph * SS;
  const sub = new Uint8Array(stride * rowsTotal);

  if (region.kind === 'path') {
    const maxCount = options.maxSamples;
    if (region.path.length / step > maxCount) step = region.path.length / maxCount;
    const flat = region.path.toPolyline(step);
    const n = flat.length / 2;
    const px = new Float64Array(n), py = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const wx = M[0] * flat[2 * i] + M[3] * flat[2 * i + 1] + M[6];
      const wy = M[1] * flat[2 * i] + M[4] * flat[2 * i + 1] + M[7];
      const q = toPixel(view, wx, wy);
      px[i] = q[0];
      py[i] = q[1];
    }
    // Non-zero winding rule with one scanline per subpixel row.
    const crossings = [];
    for (let r = 0; r < rowsTotal; r++) {
      const y = (r + 0.5) / SS;
      crossings.length = 0;
      for (let i = 0; i < n; i++) {
        const k = i + 1 === n ? 0 : i + 1;
        const y0 = py[i], y1 = py[k];
        if (y0 <= y && y < y1) crossings.push([px[i] + ((y - y0) * (px[k] - px[i])) / (y1 - y0), 1]);
        else if (y1 <= y && y < y0) crossings.push([px[i] + ((y - y0) * (px[k] - px[i])) / (y1 - y0), -1]);
      }
      if (crossings.length < 2) continue;
      crossings.sort((a, b) => a[0] - b[0]);
      let winding = 0;
      for (let c = 0; c + 1 < crossings.length; c++) {
        winding += crossings[c][1];
        if (winding !== 0) {
          let c0 = Math.ceil(crossings[c][0] * SS - 0.5);
          let c1 = Math.ceil(crossings[c + 1][0] * SS - 0.5) - 1;
          if (c0 < 0) c0 = 0;
          if (c1 > stride - 1) c1 = stride - 1;
          const base = r * stride;
          for (let x = c0; x <= c1; x++) sub[base + x] = 1;
        }
      }
    }
    return { inside: insideFromSub(sub, view, SS), f: null, p: null };
  }

  // Sweep region. Keep the mesh within the sample limit by widening the step.
  const cols = region.profile.length / step + 1;
  const rows = region.path.length / step + 1;
  if (cols * rows > options.maxSamples) step *= Math.sqrt((cols * rows) / options.maxSamples);

  // Pass 1 marks coverage and records the pair wherever a triangle contains a pixel center.
  const f = new Float32Array(pw * ph).fill(NaN);
  const p = new Float32Array(pw * ph).fill(NaN);
  const hit = new Uint8Array(pw * ph);

  visitSweepTriangles(region, M, view, step, (ax, ay, fa, pa, bx, by, fb, pb, cx, cy, fc, pc) => {
    markTriangle(sub, stride, rowsTotal, SS, ax, ay, bx, by, cx, cy);
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-12) return;
    const i0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5));
    const i1 = Math.min(pw - 1, Math.ceil(Math.max(ax, bx, cx) - 0.5) - 1);
    const j0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5));
    const j1 = Math.min(ph - 1, Math.ceil(Math.max(ay, by, cy) - 0.5) - 1);
    for (let j = j0; j <= j1; j++) {
      const y = j + 0.5;
      for (let i = i0; i <= i1; i++) {
        const x = i + 0.5;
        const w1 = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / area;
        const w2 = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / area;
        const w0 = 1 - w1 - w2;
        const e = -1e-9;
        if (w0 < e || w1 < e || w2 < e) continue;
        const nf = w0 * fa + w1 * fb + w2 * fc;
        const np = w0 * pa + w1 * pb + w2 * pc;
        const idx = j * pw + i;
        if (hit[idx] === 0 || np < p[idx] || (np === p[idx] && nf < f[idx])) {
          hit[idx] = 1;
          f[idx] = nf;
          p[idx] = np;
        }
      }
    }
  });

  const inside = insideFromSub(sub, view, SS);

  // Pass 2 gives the nearest point to inside pixels whose center no triangle contains.
  let missing = 0;
  for (let i = 0; i < inside.length; i++) if (inside[i] && !hit[i]) missing++;
  if (missing > 0) {
    const best = new Float32Array(pw * ph).fill(Infinity);
    visitSweepTriangles(region, M, view, step, (ax, ay, fa, pa, bx, by, fb, pb, cx, cy, fc, pc) => {
      const i0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
      const i1 = Math.min(pw - 1, Math.floor(Math.max(ax, bx, cx)));
      const j0 = Math.max(0, Math.floor(Math.min(ay, by, cy)));
      const j1 = Math.min(ph - 1, Math.floor(Math.max(ay, by, cy)));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const idx = j * pw + i;
          if (!inside[idx] || hit[idx]) continue;
          const q = closestBary(i + 0.5, j + 0.5, ax, ay, bx, by, cx, cy);
          const nf = q[0] * fa + q[1] * fb + q[2] * fc;
          const np = q[0] * pa + q[1] * pb + q[2] * pc;
          if (q[3] < best[idx] || (q[3] === best[idx] && (np < p[idx] || (np === p[idx] && nf < f[idx])))) {
            best[idx] = q[3];
            f[idx] = nf;
            p[idx] = np;
          }
        }
      }
    });
  }
  // A pixel can be inside by coverage and still end up with no pair only when the mesh was degenerate there.
  for (let i = 0; i < inside.length; i++) {
    if (inside[i] && Number.isNaN(f[i])) inside[i] = 0;
  }
  return { inside, f, p };
}
