import fs from 'node:fs';
import { PNG } from 'pngjs';
import { materialMask } from '../../../../../scripts/art/infantry-static-review-pixels.mjs';
import { STRIP } from '../../../../src/renderer/rigs/bow_gameplay_review_metadata.js';

const source = new URL('../sources/cardinal-idle-run.png', import.meta.url);
const output = new URL('../generated/', import.meta.url);
const raw = PNG.sync.read(fs.readFileSync(source));
const { width, height } = raw;
const expectedRows = Math.ceil(STRIP.frameCount / STRIP.frameColumns);
if (width !== STRIP.frameWidth * STRIP.frameColumns || height !== STRIP.frameHeight * expectedRows) {
  throw new Error(`Unexpected Bow Disciple atlas dimensions: ${width} × ${height}`);
}

const fixed = new PNG({ width, height });
const paint = new PNG({ width, height });
for (let i = 0; i < raw.data.length; i += 4) {
  const [r, g, b, alphaByte] = raw.data.subarray(i, i + 4);
  const alpha = alphaByte / 255;
  const mask = materialMask(r, g, b);
  const paintAlpha = alpha * mask;
  // The fixed layer sits under the paint in source-over compositing.
  const fixedAlpha = paintAlpha < 1 ? (alpha - paintAlpha) / (1 - paintAlpha) : 0;
  fixed.data.set([
    Math.round(r - (r - g) * mask),
    g,
    Math.round(b - (b - g) * mask),
    Math.round(fixedAlpha * 255),
  ], i);
  const light = Math.max(r, g, b);
  paint.data.set([light, light, light, Math.round(paintAlpha * 255)], i);
}

fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(new URL('fixed.png', output), PNG.sync.write(fixed));
fs.writeFileSync(new URL('paint.png', output), PNG.sync.write(paint));
fs.copyFileSync(source, new URL('neutral.png', output));
fs.writeFileSync(new URL('strip.json', output), JSON.stringify(STRIP, null, 2));
