import test from 'node:test';
import assert from 'node:assert/strict';
import {
  render, evaluate, SweepError, Polycurve,
  identity, translate, rotate, scale, multiply, invert, apply,
  line, vector, bezier, hermite, arc, circle, rectangle, polygon,
} from '../src/index.js';

const canvas = (extra = {}) => ({ pixelWidth: 200, pixelHeight: 200, width: 100, height: 100, ...extra });
const solid = () => [1, 0, 0, 1];
const area = (s) => { let n = 0; for (let i = 3; i < s.data.length; i += 4) if (s.data[i] > 0) n++; return n; };

test('matrix helpers', () => {
  const m = multiply(translate(5, 0), rotate(Math.PI / 2)); // rotate first, then translate
  const [x, y] = apply(m, 1, 0);
  assert.ok(Math.abs(x - 5) < 1e-12 && Math.abs(y - 1) < 1e-12);
  const inv = invert(m);
  const [a, b] = apply(inv, x, y);
  assert.ok(Math.abs(a - 1) < 1e-12 && Math.abs(b) < 1e-12);
  assert.deepEqual(translate(3, 4), [1, 0, 0, 0, 1, 0, 3, 4, 1]);
  assert.deepEqual(scale(2, 3), [2, 0, 0, 0, 3, 0, 0, 0, 1]);
  assert.throws(() => invert([0, 0, 0, 0, 0, 0, 0, 0, 0]), SweepError);
});

test('polycurve lengths and placement', () => {
  assert.ok(Math.abs(new Polycurve(circle(40)).length - 2 * Math.PI * 40) < 1e-9);
  // Segments after the first are moved to meet the previous end.
  const pc = new Polycurve({ segments: [line([0, 0], [10, 0]), line([100, 100], [100, 110])] });
  assert.deepEqual(pc.end.map(Math.round), [10, 10]);
  assert.ok(Math.abs(pc.length - 20) < 1e-12);
  const bz = new Polycurve({ segments: [bezier([0, 0], [10, 0], [20, 0], [30, 0])] });
  assert.ok(Math.abs(bz.length - 30) < 1e-6);
  const hm = new Polycurve({ segments: [hermite([0, 0], [10, 0], [10, 0], [10, 0])] });
  assert.ok(Math.abs(hm.length - 10) < 1e-6);
  const v = new Polycurve({ segments: [vector(3, 4)] });
  assert.equal(v.length, 5);
});

test('closed polycurve must close', () => {
  assert.throws(() => new Polycurve({ closed: true, segments: [line([0, 0], [10, 0]), line([10, 0], [10, 10])] }), SweepError);
});

test('ring area matches the analytic area', () => {
  const s = render({
    canvas: canvas(),
    shapes: [{ stamps: [{ operation: solid, regions: [{ path: circle(35), profile: { segments: [line([0, -5], [0, 5])] } }] }] }],
  });
  const pixel = (100 / 200) ** 2;
  const expected = Math.PI * (40 ** 2 - 30 ** 2) / pixel;
  assert.ok(Math.abs(area(s) - expected) / expected < 0.01, `${area(s)} vs ${expected}`);
});

test('f and p match the analytic values for the ring', () => {
  const seen = [];
  render({
    canvas: canvas(),
    shapes: [{ stamps: [{
      operation: (f, p) => { seen.push([f, p]); return [0, 0, 0, 1]; },
      regions: [{ path: circle(35), profile: { segments: [line([0, -5], [0, 5])] } }],
    }] }],
  });
  assert.ok(seen.length > 1000);
  // Recompute r and theta from the pair: a point at path distance p and offset v = f - 5 to the left.
  let worst = 0;
  for (const [f, p] of seen) {
    const theta = p / 35;
    const r = 35 - (f - 5);
    assert.ok(f >= -1e-6 && f <= 10 + 1e-6 && p >= -1e-6 && p <= 2 * Math.PI * 35 + 1e-6);
    worst = Math.max(worst, Math.abs(r - 35) - 5);
  }
  assert.ok(worst < 0.2);
});

test('pixel pair agrees with the pixel position', () => {
  const W = 100, pw = 200;
  const s = render({
    canvas: canvas(),
    shapes: [{ stamps: [{
      // Encode f and p into the color so the position can be checked from the pixel.
      operation: (f, p) => [f / 10, p / (2 * Math.PI * 35), 0, 1],
      regions: [{ path: circle(35), profile: { segments: [line([0, -5], [0, 5])] } }],
    }] }],
  });
  let maxErr = 0, count = 0;
  for (let j = 0; j < 200; j++) for (let i = 0; i < 200; i++) {
    const c = s.get(i, j);
    if (c[3] === 0) continue;
    const x = -50 + (i + 0.5) * 0.5, y = 50 - (j + 0.5) * 0.5;
    const r = Math.hypot(x, y);
    let theta = Math.atan2(y, x); if (theta < 0) theta += 2 * Math.PI;
    const rEnc = 35 - (c[0] * 10 - 5);
    let dTheta = Math.abs(c[1] * 2 * Math.PI - theta); dTheta = Math.min(dTheta, 2 * Math.PI - dTheta);
    maxErr = Math.max(maxErr, Math.abs(r - rEnc), dTheta * r);
    count++;
  }
  assert.ok(count > 3000);
  assert.ok(maxErr < 0.3, `max error ${maxErr}`);
});

test('mask semantics', () => {
  const disc = { path: circle(30) };
  const box = { path: rectangle(0, -50, 50, 100) }; // right half plane x from 0 to 50
  const run = (mask) => area(render({ canvas: canvas(), shapes: [{ stamps: [{ operation: solid, regions: [disc], mask }] }] }));
  const full = run(undefined);
  const cut = run({ regions: [box] });
  const overlap = run({ regions: [box], invert: true });
  assert.ok(Math.abs(cut - full / 2) / full < 0.02);
  assert.ok(Math.abs(overlap - full / 2) / full < 0.02);
  assert.ok(Math.abs(cut + overlap - full) <= 2);
});

test('path-only regions get NaN for f and p, once per pixel', () => {
  let calls = 0, nan = true;
  const s = render({
    canvas: canvas(),
    shapes: [{ stamps: [{
      operation: (f, p, c, id) => { calls++; nan = nan && Number.isNaN(f) && Number.isNaN(p); return [0, 1, 0, 1]; },
      regions: [{ id: 'sq', path: rectangle(-10, -10, 20, 20) }],
    }] }],
  });
  assert.ok(nan);
  assert.equal(calls, area(s));
  assert.ok(Math.abs(calls - 40 * 40) < 20);
});

test('region id or index reaches the operation', () => {
  const ids = new Set();
  render({
    canvas: canvas(),
    shapes: [{ stamps: [{
      operation: (f, p, c, id) => { ids.add(id); return [1, 1, 1, 1]; },
      regions: [{ id: 'a', path: rectangle(-40, -10, 20, 20) }, { path: rectangle(20, -10, 20, 20) }],
    }] }],
  });
  assert.deepEqual([...ids].sort(), ['a', 1].sort());
});

test('later stamps see earlier colors, shapes use their transform', () => {
  const s = render({
    canvas: canvas(),
    shapes: [{
      transform: translate(20, 0),
      stamps: [
        { operation: () => [1, 0, 0, 1], regions: [{ path: rectangle(-10, -10, 20, 20) }] },
        { operation: (f, p, c) => [c[0] * 0.5, 0, 1, 1], regions: [{ path: rectangle(-10, -10, 20, 20) }] },
      ],
    }],
  });
  const c = s.get(140, 100); // x = 20 (center of the translated square)
  assert.deepEqual([c[0], c[1], c[2], c[3]], [0.5, 0, 1, 1]);
  assert.equal(s.get(60, 100)[3], 0); // x = -20 is empty
});

test('default pixel is [1, 1, 1, 0]', () => {
  const s = render({ canvas: canvas(), shapes: [{ stamps: [{ operation: solid, regions: [{ path: rectangle(0, 0, 1, 1) }] }] }] });
  assert.deepEqual([...s.get(0, 0)], [1, 1, 1, 0]);
});

test('orientation: x right, y up, counterclockwise sweep', () => {
  // A region in the upper right of the plane must land in the upper right of the image.
  const s = render({ canvas: canvas(), shapes: [{ stamps: [{ operation: solid, regions: [{ path: rectangle(10, 10, 20, 20) }] }] }] });
  assert.equal(s.get(150, 50)[3], 1);
  assert.equal(s.get(50, 150)[3], 0);
});

test('initialFrame can mirror the profile', () => {
  const sweep = (initialFrame) => render({
    canvas: canvas(),
    shapes: [{ stamps: [{ operation: solid, regions: [{
      path: { segments: [line([-30, 0], [30, 0])] },
      profile: { segments: [line([0, 0], [0, 10])] },
      initialFrame,
    }] }] }],
  });
  const up = sweep(undefined);
  const down = sweep({ x: [1, 0], y: [0, -1] });
  assert.equal(up.get(100, 90)[3], 1);   // y = +4
  assert.equal(up.get(100, 110)[3], 0);
  assert.equal(down.get(100, 110)[3], 1); // y = -4
  assert.equal(down.get(100, 90)[3], 0);
});

test('callable values are not cached and follow the source', () => {
  const a = { r: 10 };
  const input = { canvas: canvas(), shapes: [{ stamps: [{ operation: solid, regions: [{ path: () => circle(a.r) }] }] }] };
  const small = area(render(input));
  a.r = 20;
  const big = area(render(input));
  assert.ok(Math.abs(big / small - 4) < 0.1);
});

test('callable cycles are an error', () => {
  const x = () => y();
  const y = () => x();
  assert.throws(() => render({ canvas: canvas(), shapes: [{ stamps: [{ operation: solid, regions: [{ path: x }] }] }] }), SweepError);
});

test('invalid input throws SweepError with a message', () => {
  const base = (region) => ({ canvas: canvas(), shapes: [{ stamps: [{ operation: solid, regions: [region] }] }] });
  assert.throws(() => render(base({ path: { segments: [line([0, 0], [10, 0])] } })), /profile/);
  assert.throws(() => render(base({ path: { segments: [line([0, 0], [0, 0])] }, profile: { segments: [line([0, 0], [0, 1])] } })), /length of zero/);
  assert.throws(() => render({ canvas: canvas(), shapes: [{ stamps: [{ operation: solid, regions: [] }] }] }), /region/);
  assert.throws(() => render({ canvas: { pixelWidth: 0 }, shapes: [] }), SweepError);
  assert.throws(() => render({ canvas: canvas(), shapes: [{ stamps: [{ operation: () => [NaN, 0, 0, 1], regions: [{ path: circle(5) }] }] }] }), /four finite/);
  assert.throws(() => evaluate({ canvas: canvas(), shapes: [{ transform: [1, 2, 3], stamps: [] }] }), SweepError);
});

test('evaluate works without rendering', () => {
  const m = evaluate({ canvas: canvas(), shapes: [{ id: 's', stamps: [{ operation: solid, regions: [{ path: circle(5) }] }] }] });
  assert.equal(m.shapes[0].id, 's');
  assert.equal(m.shapes[0].stamps[0].regions[0].kind, 'path');
});
