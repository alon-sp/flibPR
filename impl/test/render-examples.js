import fs from 'node:fs';
import { render } from '../src/index.js';
import { scenes } from '../examples/scenes.js';
import { surfaceToPNG } from './png.js';

fs.mkdirSync('out', { recursive: true });
for (const [name, make] of Object.entries(scenes)) {
  const t0 = performance.now();
  const s = render(make());
  console.log(name, (performance.now() - t0).toFixed(0) + ' ms');
  fs.writeFileSync(`out/${name}.png`, surfaceToPNG(s));
}
