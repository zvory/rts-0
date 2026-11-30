import {infantryGroundAnchor,infantryFrameAlignmentY} from '../client/src/renderer/rigs/infantry_ground_alignment.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { STRIP as strip } from '../client/src/renderer/rigs/rifleman_sixteen_metadata.js';
import { createInspectionPngPixiFactory, FakeContainer } from './helpers/rig_inspection_pixi.mjs';
import { _drawMuzzleFlashes } from '../client/src/renderer/muzzle_feedback.js';
import { RecordingGraphics } from './client_contracts/pixi_fakes.mjs';
import { frameStripFrameIndex, renderFrameStripUnit } from '../client/src/renderer/rigs/frame_strip_runtime.js';
import { composeTeamPaintRgba } from '../client/src/renderer/rigs/team_paint.js';

assert.equal(strip.directional.directionCount, 16);
assert.equal(strip.frameCount, 320);
assert.equal(strip.trenchOccupant, true);
assert.equal(strip.suppressNativeShadow, true);
const reached = new Set();
for (let d = 0; d < 16; d++) for (const hz of [60, 144, 240]) {
  const angle = strip.directional.firstFacing + d * Math.PI / 8;
  const entity = { facing: angle, weaponFacing: angle + Math.PI };
  const weaponDirection = (d + 8) % 16;
  for (let t = 0; t < 2200; t += 1000 / hz) {
    const idle = frameStripFrameIndex(strip, entity, { now: t, frameStripMoving: false }, {});
    const run = frameStripFrameIndex(strip, entity, { now: t, frameStripMoving: true }, {});
    assert.equal(Math.floor(idle / 4), weaponDirection);
    assert.equal(Math.floor((run - 64) / 8), d);
    reached.add(idle); reached.add(run);
  }
  const shot = {};
  for (let t = 0; t < 1100; t += 1000 / hz) {
    const fire = frameStripFrameIndex(strip, { ...entity, targetId: 2 }, {
      now: t, recoilProgress: t < 420 ? 1 : 0, recoilPhase: t / 420, recoilWeaponKind: 'rifleman_rifle',
    }, shot);
    assert.equal(Math.floor((fire - 192) / 8), weaponDirection);
    reached.add(fire);
  }
  assert.equal(frameStripFrameIndex(strip, entity, { now: 2000, occupiedTrench: true, frameStripMoving: true }, {}),
    192 + weaponDirection * 8);
}
assert.equal(reached.size, 272);
const root = 'client/assets/rigs/';
const combined = root + 'rifleman-c-sixteen-cartoon-v1';
const manifest = JSON.parse(fs.readFileSync(combined + '/manifest.json'));
const sources = manifest.inputs.map(name => ({ name, strip: JSON.parse(fs.readFileSync(root + name + '/generated/strip.json')) }));
let exactCells = 0;
const layers = {};
for (const layer of ['fixed', 'paint', 'neutral']) {
  const dest = PNG.sync.read(fs.readFileSync(combined + '/generated/' + layer + '.png'));
  layers[layer] = dest;
  assert(dest.width <= 2048 && dest.height <= 2048);
  const source = sources.map(s => PNG.sync.read(fs.readFileSync(root + s.name + '/generated/' + layer + '.png')));
  for (const m of manifest.mapping) {
    const s = source[m.input];
    // Every source pixel with coverage survives unchanged at the translated cell coordinate.
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      const a = ((Math.floor(m.sourceFrame / 16) * 128 + y) * s.width + m.sourceFrame % 16 * 128 + x) * 4;
      const dx = x - m.crop[0], dy = y - m.crop[1];
      if (dx < 0 || dx >= strip.frameWidth || dy < 0 || dy >= strip.frameHeight) {
        assert.equal(s.data[a + 3], 0, 'only transparent padding may be removed');
      } else {
        const b = ((Math.floor(m.frame / strip.frameColumns) * strip.frameHeight + dy) * dest.width + m.frame % strip.frameColumns * strip.frameWidth + dx) * 4;
        assert.deepEqual(dest.data.subarray(b, b + 4), s.data.subarray(a, a + 4));
      }
    }
    const original = sources[m.input].strip;
    assert.deepEqual(strip.shadowVolumesByFrame[m.frame], original.shadowVolumesByFrame[m.sourceFrame]);
    assert.deepEqual(strip.poseGeometry.muzzleByFrame[m.frame], original.poseGeometry.muzzleByFrame[m.sourceFrame]);
    assert.deepEqual(strip.frameOrigins[m.frame], original.frameOrigins[m.sourceFrame].map((v, a) => v - m.crop[a]));
    const bounds = original.poseGeometry.frameBounds[m.sourceFrame];
    assert.deepEqual(strip.poseGeometry.frameBounds[m.frame], { ...bounds, x: bounds.x - m.crop[0], y: bounds.y - m.crop[1] });
    assert.equal(strip.worldScale, original.worldScale);
    exactCells++;
  }
}
for (const color of [0xffffff, 0x0072b2, 0xd55e00]) {
  const rgba = composeTeamPaintRgba(layers.fixed.data, layers.paint.data, color);
  for (let i = 3; i < rgba.length; i += 4) assert.equal(rgba[i], layers.neutral.data[i]);
}
console.log(`Sixteen bearings and 272 active frames; all 320 authored frames retained at 60/144/240Hz; ${exactCells} lossless layer cells, world anchors, muzzle origins, model shadows and palette alpha verified.`);

const harness = { _liveRigPools: { units: new Map() }, _seen: { units: new Set() },
  layers: { units: new FakeContainer() }, _rigPixiFactory: createInspectionPngPixiFactory() };
for (let d = 0; d < 16; d++) for (const occupiedTrench of [false, true]) {
  const facing = strip.directional.firstFacing + d * Math.PI / 8;
  const entity = { id: 1, kind: 'rifleman', x: 100, y: 200, facing, weaponFacing: facing };
  const instance = renderFrameStripUnit(harness, entity, strip, {}, {
    poolName: 'units', layerName: 'units', renderContext: { now: 300, occupiedTrench, frameStripMoving: false },
  });
  const frame = instance._frameIndex;
  const expected = infantryGroundAnchor(entity,{occupiedTrench}).y + ((strip.poseGeometry.frameBounds[frame].y - strip.frameOrigins[frame][1]) * strip.worldScale
    + infantryFrameAlignmentY(strip,frame,{occupiedTrench}) + (occupiedTrench ? 15 : 0)) * (occupiedTrench ? .85 : 1);
  assert(Math.abs(instance.visualTopY - expected) < 1e-8);
  assert.equal(Boolean(instance.sprite.mask), occupiedTrench);
  if (!occupiedTrench) {
    const g = new RecordingGraphics();
    const firingFrame = 192 + d * 8 + 1;
    _drawMuzzleFlashes.call({ visualNow: () => 350, _feedbackGfx: g,
      _experimentalRiflemanFrameStrip: () => ({ strip }),
      _liveRigPools: { liveUnitRigs: new Map([[entity.id, { _frameIndex: firingFrame }]]) },
    }, { entityById: () => entity, liveMuzzleFlashes: () => [{ from: entity.id, createdAt: 350, weaponKind: 'rifleman_rifle' }] });
    const flash = g.calls.find(call => call[0] === 'drawCircle');
    assert.equal(flash[1], entity.x + strip.poseGeometry.muzzleByFrame[firingFrame].x);
    assert(Math.abs(flash[2] - (infantryGroundAnchor(entity).y + strip.poseGeometry.muzzleByFrame[firingFrame].y + infantryFrameAlignmentY(strip,firingFrame))) < 1e-8);
  }
}
for (const instance of harness._liveRigPools.units.values()) instance.destroy();
console.log('Sixteen-heading runtime HP/trench envelopes and native muzzle origins passed.');
