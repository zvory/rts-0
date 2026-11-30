import fs from 'node:fs';
import crypto from 'node:crypto';
import { PNG } from 'pngjs';

const parent = 'client/assets/rigs/';
const name = 'rifleman-c-sixteen-cartoon-v1', root = parent + name;
const roots = ['rifleman-c-eight-cartoon-v1', 'rifleman-c-intermediate-cartoon-v1'];
const inputs = roots.map(name => ({
  root: parent + name,
  strip: JSON.parse(fs.readFileSync(parent + name + '/generated/strip.json')),
  images: Object.fromEntries(['fixed', 'paint', 'neutral'].map(layer =>
    [layer, PNG.sync.read(fs.readFileSync(parent + name + '/generated/' + layer + '.png'))])),
}));
const headings = ['s', 'ssw', 'sw', 'wsw', 'w', 'wnw', 'nw', 'nnw', 'n', 'nne', 'ne', 'ene', 'e', 'ese', 'se', 'sse'];
// Remove transparent cell padding only. Twenty columns keep all browser textures <=2048.
const cellWidth = 102, cellHeight = 124, columns = 20;
const width = cellWidth * columns, height = cellHeight * 16;
const mapping = [];
for (let d = 0; d < 16; d++) {
  for (const [action, count, from, to] of [['idle', 4, 0, 0], ['run', 8, 32, 64], ['shoot', 8, 96, 192]]) {
    for (let pose = 0; pose < count; pose++) {
      const input = d % 2, sourceFrame = from + Math.floor(d / 2) * count + pose;
      let left = 128, top = 128, right = -1, bottom = -1;
      for (const image of Object.values(inputs[input].images)) {
        for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
          const i = ((Math.floor(sourceFrame / 16) * 128 + y) * image.width + sourceFrame % 16 * 128 + x) * 4;
          if (image.data[i + 3]) {
            left = Math.min(left, x); top = Math.min(top, y);
            right = Math.max(right, x); bottom = Math.max(bottom, y);
          }
        }
      }
      if (right - left + 1 > cellWidth - 4 || bottom - top + 1 > cellHeight - 4) throw Error('Cell exceeds gutters');
      mapping.push({ heading: headings[d], action, pose, input, sourceFrame, frame: to + d * count + pose, crop: [left - 2, top - 2] });
    }
  }
}
fs.mkdirSync(root + '/generated', { recursive: true });
const hashes = {};
for (const layer of ['fixed', 'paint', 'neutral']) {
  const out = new PNG({ width, height });
  for (const m of mapping) {
    const source = inputs[m.input].images[layer];
    for (let y = 0; y < cellHeight; y++) for (let x = 0; x < cellWidth; x++) {
      const sx = x + m.crop[0], sy = y + m.crop[1];
      if (sx < 0 || sx >= 128 || sy < 0 || sy >= 128) continue;
      const a = ((Math.floor(m.sourceFrame / 16) * 128 + sy) * source.width + m.sourceFrame % 16 * 128 + sx) * 4;
      const b = ((Math.floor(m.frame / columns) * cellHeight + y) * width + m.frame % columns * cellWidth + x) * 4;
      out.data.set(source.data.subarray(a, a + 4), b);
    }
  }
  const bytes = PNG.sync.write(out);
  fs.writeFileSync(root + '/generated/' + layer + '.png', bytes);
  hashes[layer] = crypto.createHash('sha256').update(bytes).digest('hex');
}
const base = '/assets/rigs/' + name + '/generated/', strip = structuredClone(inputs[0].strip);
Object.assign(strip, {
  image: base + 'neutral.png', imageVersion: 'rifleman-sixteen-cartoon-2-lossless-padding',
  frameWidth: cellWidth, frameHeight: cellHeight, frameColumns: columns, frameCount: 320,
  teamPaint: { baseImage: base + 'fixed.png', paintImage: base + 'paint.png' },
  directional: { ...strip.directional, directionCount: 16, firstFacing: Math.PI / 2, idleStart: 0, runStart: 64, firingStart: 192 },
  frameOrigins: [], shadowVolumesByFrame: [], poseGeometry: { frameBounds: [], muzzleByFrame: [] },
});
for (const m of mapping) {
  const s = inputs[m.input].strip, bounds = s.poseGeometry.frameBounds[m.sourceFrame];
  strip.frameOrigins[m.frame] = s.frameOrigins[m.sourceFrame].map((v, a) => v - m.crop[a]);
  strip.shadowVolumesByFrame[m.frame] = s.shadowVolumesByFrame[m.sourceFrame];
  strip.poseGeometry.frameBounds[m.frame] = { ...bounds, x: bounds.x - m.crop[0], y: bounds.y - m.crop[1] };
  strip.poseGeometry.muzzleByFrame[m.frame] = s.poseGeometry.muzzleByFrame[m.sourceFrame];
}
fs.writeFileSync(root + '/generated/strip.json', JSON.stringify(strip, null, 2));
fs.writeFileSync('client/src/renderer/rigs/rifleman_sixteen_metadata.js', 'export const STRIP = ' + JSON.stringify(strip) + ';\n');
fs.writeFileSync(root + '/manifest.json', JSON.stringify({
  status: 'User visually approved complete sixteen-direction Lab on 2026-11-29; selected behind experimental graphics',
  method: 'Exact source pixel copies with transparent padding trimmed to fit the 2048px texture limit. Matching frame origin and bounds translations preserve world registration. No generation, recoloring, resizing or changed muzzle/shadow geometry.',
  headingOrder: headings, inputs: roots, mapping, sha256: hashes,
}, null, 2));
console.log(JSON.stringify({ root, frames: mapping.length, headings: 16, width, height }));
