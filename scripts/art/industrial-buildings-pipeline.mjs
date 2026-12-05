import fs from 'node:fs';
import crypto from 'node:crypto';
import { PNG } from 'pngjs';
import puppeteer from 'puppeteer-core';

const root = 'client/assets/rigs/industrial-buildings-v1';
const registrations = {
  'vehicle-a1': { span: [140, 1115], anchor: [627, 752], worldSpan: 148,
    landmark: 'outer front service-pad width', visualTop: -90, soilSpan: 256 },
  'gun-a1': { span: [147, 1112], anchor: [627, 826], worldSpan: 118,
    landmark: 'outer artillery-hall roof width', visualTop: -92, soilSpan: 208 },
  'gun-balanced-v1': { span: [70, 1184], anchor: [627, 930], worldSpan: 118,
    landmark: 'outer hall roof width', visualTop: -92, soilSpan: 208 },
  'engineering-a1': { span: [146, 1107], anchor: [627, 780], worldSpan: 125,
    landmark: 'flat laboratory roof width', visualTop: -98, soilSpan: 224 },
};
const smooth = (lo, hi, value) => {
  const t = Math.max(0, Math.min(1, (value - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};
const check = process.argv.includes('--check');
function output(file, bytes) {
  if (check) {
    if (!fs.existsSync(file) || !fs.readFileSync(file).equals(Buffer.from(bytes))) {
      throw new Error(`Missing or stale industrial building output: ${file}`);
    }
  } else fs.writeFileSync(file, bytes);
}
const browser = await puppeteer.launch({
  headless: true,
  executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
});
try {
  const page = await browser.newPage();
  const manifest = [];
  for (const [kind, registration] of Object.entries(registrations)) {
    const file = `${root}/${kind}/source.png`, bytes = fs.readFileSync(file);
    const source = PNG.sync.read(bytes);
    const fixed = new PNG({ width: source.width, height: source.height });
    const paint = new PNG({ width: source.width, height: source.height });
    let paintPixels = 0;
    for (let i = 0; i < source.data.length; i += 4) {
      const [r, g, b, a0] = source.data.subarray(i, i + 4), alpha = a0 < 16 ? 0 : a0 / 255;
      const chroma = Math.max(0, Math.min(r, b) - g) / 255;
      const purity = smooth(.18, .28, (b - g) / Math.max(2.55, r - g));
      const mask = purity * smooth(.025, .09, chroma), p = alpha * mask;
      const baseAlpha = p < 1 ? (alpha - p) / (1 - p) : 0;
      fixed.data.set([Math.round(r - (r - g) * mask), g,
        Math.round(b - (b - g) * mask), Math.round(baseAlpha * 255)], i);
      const light = Math.max(r, g, b);
      paint.data.set([light, light, light, Math.round(p * 255)], i);
      if (p > .5) paintPixels++;
    }
    const worldPerSource = registration.worldSpan / (registration.span[1] - registration.span[0]);
    const scale = worldPerSource * 4;
    const packed = await page.evaluate(async ({ fixed, paint, anchor, scale, offset }) => {
      const canvas = document.createElement('canvas'); canvas.width = offset + 2048; canvas.height = 1024;
      const ctx = canvas.getContext('2d');
      for (const [column, data] of [fixed, paint].entries()) {
        const image = new Image(); image.src = 'data:image/png;base64,' + data; await image.decode();
        ctx.drawImage(image, offset + column * 1024 + 512 - anchor[0] * scale,
          512 - anchor[1] * scale, image.width * scale, image.height * scale);
      }
      const cropped = document.createElement('canvas'); cropped.width = 2048; cropped.height = 1024;
      cropped.getContext('2d').putImageData(ctx.getImageData(offset, 0, 2048, 1024), 0, 0);
      return cropped.toDataURL().split(',')[1];
    }, { fixed: PNG.sync.write(fixed).toString('base64'),
      paint: PNG.sync.write(paint).toString('base64'), anchor: registration.anchor, scale, offset: kind === 'engineering-a1' ? 2048 : 0 });
    const atlas = Buffer.from(packed, 'base64');
    output(`${root}/${kind}/atlas.png`, atlas);
    manifest.push({ kind, source: `${kind}/source.png`, sourceSha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      sourceSize: [source.width, source.height], sourceGroundAnchor: registration.anchor,
      structuralSpan: registration.span, landmark: registration.landmark,
      worldSpan: registration.worldSpan, worldPixelsPerMetre: 10, worldPerSource,
      uniformPackScale: scale, cameraElevationAboveGround: 45, tiltFromVertical: 45,
      pixelsPerUnit: 4, frameSize: [1024, 1024], frameGroundAnchor: [512, 512],
      frames: ['fixed', 'team-paint'], visualTop: registration.visualTop, soilSpan: registration.soilSpan, paintPixels,
      atlasSha256: crypto.createHash('sha256').update(atlas).digest('hex'),
      registrationUncertainty: 'User-reviewed manual broad-span and ground registration; approximately +/-6 source pixels',
    });
  }
  output(`${root}/packing.json`, JSON.stringify({ status: 'user approved for integration',
    method: 'Source-resolution chroma/purity separation, then alpha-aware uniform downsampling',
    registrations: manifest }, null, 2) + '\n');
  console.log(`Industrial building atlases ${check ? 'verified exactly' : 'generated'}.`);
} finally { await browser.close(); }
