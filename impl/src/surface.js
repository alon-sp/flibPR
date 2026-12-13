/** Pixel storage. Colors are [r, g, b, a] from 0 to 1, rows from the top, columns from the left. */
export class Surface {
  constructor(width, height, fill = [1, 1, 1, 0]) {
    this.width = width;
    this.height = height;
    this.data = new Float32Array(width * height * 4);
    for (let i = 0; i < width * height; i++) this.data.set(fill, i * 4);
  }

  /** Color at column i and row j, as a new array. */
  get(i, j) {
    const o = (j * this.width + i) * 4;
    const d = this.data;
    return [d[o], d[o + 1], d[o + 2], d[o + 3]];
  }

  set(i, j, color) {
    this.data.set(color, (j * this.width + i) * 4);
  }

  /** Uint8ClampedArray of non-premultiplied RGBA, the layout of ImageData. */
  toRGBA8() {
    const out = new Uint8ClampedArray(this.data.length);
    for (let i = 0; i < out.length; i++) {
      const v = this.data[i];
      out[i] = Math.round((v < 0 ? 0 : v > 1 ? 1 : v) * 255);
    }
    return out;
  }

  /** ImageData for a canvas 2D context. Works in a browser. */
  toImageData() {
    return new ImageData(this.toRGBA8(), this.width, this.height);
  }
}
