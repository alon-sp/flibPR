import { render } from './render.js';

/** Draws a Surface onto a canvas element, resizing the element's pixel buffer to match. */
export function drawSurface(surface, canvasElement) {
  canvasElement.width = surface.width;
  canvasElement.height = surface.height;
  canvasElement.getContext('2d').putImageData(surface.toImageData(), 0, 0);
}

/** Renders the input and draws it on the canvas element. Returns the Surface and the time taken in milliseconds. */
export function renderToCanvas(input, canvasElement, options) {
  const t0 = performance.now();
  const surface = render(input, options);
  const timeMs = performance.now() - t0;
  drawSurface(surface, canvasElement);
  return { surface, timeMs };
}
