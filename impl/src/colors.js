/*
 * Optional color helpers for writing operations. A color is an array
 * [r, g, b, a] with every number from 0 to 1.
 */

export const rgba = (r, g, b, a = 1) => [r, g, b, a];

/** Linear mix of two colors, t from 0 to 1. */
export function mix(c0, c1, t) {
  return [
    c0[0] + (c1[0] - c0[0]) * t,
    c0[1] + (c1[1] - c0[1]) * t,
    c0[2] + (c1[2] - c0[2]) * t,
    c0[3] + (c1[3] - c0[3]) * t,
  ];
}

/** Standard alpha compositing of the color `top` over the color `bottom`, both not premultiplied. */
export function over(top, bottom) {
  const a = top[3] + bottom[3] * (1 - top[3]);
  if (a <= 0) return [0, 0, 0, 0];
  const k = bottom[3] * (1 - top[3]);
  return [
    (top[0] * top[3] + bottom[0] * k) / a,
    (top[1] * top[3] + bottom[1] * k) / a,
    (top[2] * top[3] + bottom[2] * k) / a,
    a,
  ];
}

/** Color from hue in degrees and saturation, lightness and alpha from 0 to 1. */
export function hsl(h, s, l, a = 1) {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [r + m, g + m, b + m, a];
}

/** Smooth step from 0 to 1 between the edges e0 and e1. */
export function smoothstep(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
