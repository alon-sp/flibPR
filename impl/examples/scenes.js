import {
  translate, rotate, scale, multiply,
  line, vector, bezier, hermite, arc, circle, rectangle, polygon, polyline,
  hsl, mix, smoothstep,
} from '../src/index.js';

const canvas = (extra = {}) => ({ pixelWidth: 500, pixelHeight: 500, width: 100, height: 100, ...extra });

/** Ring with radius 30 to 40. f goes across the ring and p goes around it. */
export function ring() {
  return {
    canvas: canvas(),
    shapes: [{
      id: 'ring',
      stamps: [{
        operation: (f, p, c) => hsl((p / (2 * Math.PI * 35)) * 360, 0.8, 0.35 + 0.3 * (f / 10)),
        regions: [{
          id: 'ring',
          path: circle(35),
          // Profile written in the sweep frame. v is the offset to the left of the path, so -5 to 5
          // around a circle of radius 35 covers radius 30 to 40.
          profile: { segments: [line([0, -5], [0, 5])] },
        }],
      }],
    }],
  };
}

/** A rectangle painted with a gradient, built as a sweep of a short line along a line. */
export function gradient() {
  return {
    canvas: canvas(),
    shapes: [{
      transform: translate(-30, -20),
      stamps: [{
        operation: (f, p) => [p / 60, f / 40, 1 - p / 60, 1],
        regions: [{
          path: { segments: [line([0, 0], [60, 0])] },
          profile: { segments: [line([0, 0], [0, 40])] },
        }],
      }],
    }],
  };
}

/** A ribbon along a Bezier curve with a width that follows a profile bump. */
export function ribbon() {
  return {
    canvas: canvas(),
    shapes: [{
      stamps: [{
        operation: (f, p, c) => {
          const t = smoothstep(0, 1, f / 8);
          return mix([0.1, 0.4, 0.9, 1], [1, 0.6, 0.1, 1], Math.min(1, p / 120 + 0.1 * t));
        },
        regions: [{
          path: { segments: [bezier([-40, -25], [-10, 45], [10, -45], [40, 25])] },
          profile: {
            segments: [
              hermite([0, -4], [0, 4], [3, 3], [3, -3]),
            ],
          },
        }],
      }],
    }],
  };
}

/** Badge. A filled circle with a square cut out, plus an inverted mask stamp that paints only the overlap. */
export function badge() {
  const disc = { id: 'disc', path: circle(35) };
  const square = rectangle(-12, -12, 24, 24);
  return {
    canvas: canvas(),
    shapes: [{
      id: 'badge',
      stamps: [
        {
          operation: () => [0.15, 0.3, 0.7, 1],
          regions: [disc],
          mask: { regions: [{ path: square, transform: rotate(Math.PI / 6) }] },
        },
        {
          operation: (f, p, c) => [1, 0.85, 0.2, 1],
          regions: [{ path: circle(20), transform: translate(0, 0) }],
          mask: { regions: [{ path: square, transform: rotate(Math.PI / 6) }], invert: true },
        },
      ],
    }],
  };
}

/** Values that depend on each other through callable objects. Edit `a` to move everything. */
export function related() {
  const a = { x: -20, y: 10, r: 14 };
  const dot = (color, getCenter) => ({
    operation: () => color,
    regions: [{ path: () => circle(a.r), transform: () => translate(...getCenter()) }],
  });
  return {
    canvas: canvas(),
    shapes: [{
      stamps: [
        dot([0.9, 0.2, 0.2, 1], () => [a.x, a.y]),
        dot([0.2, 0.7, 0.3, 1], () => [-a.x, a.y]),
        dot([0.2, 0.3, 0.9, 1], () => [0, -a.y * 1.5]),
      ],
    }],
  };
}

/** Star using a polygon, with a transform made from helpers. */
export function star() {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 38 : 16;
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    pts.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return {
    canvas: canvas(),
    shapes: [{
      transform: multiply(translate(0, 0), rotate(0.2)),
      stamps: [{
        operation: () => [0.95, 0.75, 0.1, 1],
        regions: [{ path: polygon(pts) }],
      }],
    }],
  };
}

export const scenes = { ring, gradient, ribbon, badge, related, star };
