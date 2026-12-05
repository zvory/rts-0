import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {STRIPS} from '../../client/src/renderer/rigs/sword_disciple_sixteen_metadata.js';
import {withSwordDiscipleModelShadows} from '../../client/src/renderer/rigs/sword_disciple_model_shadow.js';
import {frameStripFrameIndex} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
const root = new URL('../../client/assets/rigs/sword-disciple-shadow-v1/', import.meta.url);
const baked = JSON.parse(fs.readFileSync(new URL('model-shadow-poses.json', root)));
const provenance = JSON.parse(fs.readFileSync(new URL('provenance.json', root)));
const model = fs.readFileSync(new URL('../../' + provenance.sourceModel, import.meta.url));
assert.equal(crypto.createHash('sha256').update(model).digest('hex'), provenance.sourceModelSha256);
let count = 0;
for (const raw of STRIPS) {
  const strip = withSwordDiscipleModelShadows(raw);
  const {shadowVolumesByFrame, ...body} = strip;
  assert.deepEqual(body, raw, 'shadow decoration preserves the entire approved body strip');
  for (let direction = 0; direction < 8; direction++) {
    const phases = [[direction, 'idle'], [72 + direction, 'ready']];
    for (let phase = 0; phase < 4; phase++) {
      phases.push([8 + direction * 4 + phase, ['run3','run5','run8','run10'][phase]]);
      phases.push([40 + phase * 8 + direction, ['attack3','attack4','attack5','attack6'][phase]]);
    }
    for (const [frame, pose] of phases) {
      const parts = shadowVolumesByFrame[frame];
      assert.deepEqual(parts, baked.poses[pose], `frame ${frame} selects matching ${pose} model pose`);
      assert.equal(parts.length, 11);
      assert(Object.isFrozen(parts));
      for (const part of parts) {
        assert(part.center.every(Number.isFinite));
        assert(part.size.every(v => Number.isFinite(v) && v > 0));
      }
      count++;
    }
    const facing = -Math.PI / 2 + strip.directional.storedDirections[direction] * Math.PI / 8;
    for (let phase = 0; phase < 4; phase++) {
      const frame = frameStripFrameIndex(strip, {state:'move', facing}, {
        frameStripMoving:true, now:(phase + .1) * 1000 / strip.fps,
      });
      assert.equal(frame, 8 + direction * 4 + phase);
      assert.deepEqual(shadowVolumesByFrame[frame], baked.poses[['run3','run5','run8','run10'][phase]]);
    }
  }
  assert.equal(strip.groundContactShadow, false);
  assert.equal(strip.groundContactPointsByFrame, undefined);
}
assert.equal(count, 160);
console.log('Sword Disciple model shadows: all160 body/pose matches,11-part budget, model provenance and no foot circles passed');
