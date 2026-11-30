// Compare alpha-weighted vehicle silhouettes, excluding weapons and shadows.
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { SCOUT_CAR_PNG_RIG_ATLAS as scout } from '../../client/src/renderer/rigs/scout_car_png_atlas.js';
import { TANK_PNG_RIG_ATLAS as tank } from '../../client/src/renderer/rigs/tank_png_atlas.js';
import { SCOUT_SIXTEEN_STRIP as scoutStrip } from '../../client/src/renderer/rigs/scout_sixteen_metadata.js';
import { TANK_EIGHT_STRIP as tankStrip } from '../../client/src/renderer/rigs/tank_eight_metadata.js';
const read = url => PNG.sync.read(fs.readFileSync('client' + url.split('?')[0]));
function oldArea(atlas, ids) {
  const png = read(atlas.image), resolution = 8, extent = 128, width = extent * resolution;
  const alpha = new Float32Array(width * width);
  for (const sprite of atlas.sprites.filter(s => ids.includes(s.id))) {
    const f = sprite.frame;
    for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) {
      const sx = Math.floor((x / resolution - extent / 2) * f.pixelsPerUnitX + f.originX);
      const sy = Math.floor((y / resolution - extent / 2) * f.pixelsPerUnitY + f.originY);
      if (sx < 0 || sy < 0 || sx >= f.w || sy >= f.h) continue;
      const a = png.data[((f.y + sy) * png.width + f.x + sx) * 4 + 3] / 255;
      const i = y * width + x; alpha[i] = a + alpha[i] * (1 - a);
    }
  }
  return alpha.reduce((s, a) => s + a, 0) / resolution ** 2;
}
function meanArea(strip) {
  const png = read(strip.image), areas = [];
  for (let d = 0; d < 16; d++) {
    let area = 0;
    for (let y = 0; y < strip.frameHeight; y++) for (let x = 0; x < strip.frameWidth; x++)
      area += png.data[((Math.floor(d / strip.frameColumns) * strip.frameHeight + y) * png.width + d % strip.frameColumns * strip.frameWidth + x) * 4 + 3] / 255;
    areas.push(area * strip.worldScale ** 2);
  }
  return areas.reduce((s, a) => s + a, 0) / areas.length;
}
const oldScout = oldArea(scout, ['sprite.body']);
const oldTank = oldArea(tank, ['sprite.track.left', 'sprite.track.right', 'sprite.hull']);
const newScout = meanArea(scoutStrip), newTank = meanArea(tankStrip);
console.log(JSON.stringify({method:'alpha-weighted body silhouette area; mean of all 16 headings; weapons and shadows excluded',oldScout,oldTank,newScout,newTank,oldAreaRatio:oldScout/oldTank,newAreaRatio:newScout/newTank,scaleMultiplier:Math.sqrt((oldScout/oldTank)/(newScout/newTank))},null,2));
