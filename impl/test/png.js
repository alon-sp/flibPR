import zlib from 'node:zlib';

const table = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = table[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};

/** PNG bytes of a Surface, composited over a checkerboard so transparency is visible. */
export function surfaceToPNG(surface, { checker = true } = {}) {
  const { width: w, height: h } = surface;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let j = 0; j < h; j++) {
    raw[j * (w * 4 + 1)] = 0;
    for (let i = 0; i < w; i++) {
      const o = (j * w + i) * 4;
      const a = Math.min(1, Math.max(0, surface.data[o + 3]));
      const bg = checker ? (((i >> 3) + (j >> 3)) & 1 ? 0.8 : 1) : 1;
      for (let k = 0; k < 3; k++) {
        const v = Math.min(1, Math.max(0, surface.data[o + k]));
        raw[j * (w * 4 + 1) + 1 + i * 4 + k] = Math.round((v * a + bg * (1 - a)) * 255);
      }
      raw[j * (w * 4 + 1) + 1 + i * 4 + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 1 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
