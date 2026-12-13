// Edit this file and save. VS Code Live Preview reloads the page and redraws the scene.
// The page imports `scene` from here (an object or a function that returns one).
import {
  translate, rotate, scale, multiply,
  line, bezier, hermite, arc, circle, rectangle, polygon, polyline,
  rgba, mix, over, hsl, smoothstep,
} from './src/index.js';

export const scene = () => ({
  canvas: { pixelWidth: 500, pixelHeight: 500, width: 100, height: 100 },
  shapes: [
    {
      id: 'ring',
      stamps: [
        {
          // operation(f, p, c, id) returns the next color [r, g, b, a], each from 0 to 1.
          operation: (f, p) => hsl((p / (2 * Math.PI * 35)) * 360, 0.8, 0.35 + 0.3 * (f / 10)),
          regions: [
            {
              id: 'ring',
              path: circle(35),
              // v is the offset to the left of the path, so -5 to 5 covers radius 30 to 40.
              profile: { segments: [line([0, -5], [0, 5])] },
            },
          ],
        },
      ],
    },
  ],
});

// Optional render settings.
export const options = { supersample: 4, quality: 0.5 };
