import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {STRIPS} from '../../client/src/renderer/rigs/sword_disciple_sixteen_metadata.js';
import {withSwordDiscipleModelShadows} from '../../client/src/renderer/rigs/sword_disciple_model_shadow.js';
import {frameStripFrameIndex} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {frameStripShadowOverrides} from '../../client/src/renderer/frame_strip_shadow_overrides.js';
import {_experimentalRiflemanFrameStrip} from '../../client/src/renderer/experimental_graphics.js';
import {KIND, STATE, WEAPON_KIND} from '../../client/src/protocol.js';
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
// Exercise the actual routing seam, including page changes when the weapon and
// movement headings differ. Shadows must select the body's pose and snapped heading.
let context;
const renderer = {
  _experimentalGraphicsEnabled: true,
  _visualFrameStripTextureFor: () => ({}),
  _experimentalRiflemanFrameStrip,
  _rigRenderContextFor: () => ({...context}),
  _frameStripMovementVisual: () => ({moving: context.frameStripMoving}),
};
for (let bearing = 0; bearing < 16; bearing++) {
  const facing = -Math.PI / 2 + bearing * Math.PI / 8;
  const weaponFacing = -Math.PI / 2 + ((bearing + 8) % 16) * Math.PI / 8;
  const entity = {id: 1, kind: KIND.WARRIOR, state: STATE.MOVE, facing, weaponFacing};
  for (const moving of [false, true]) {
    for (const ready of [false, true]) {
      for (const phase of [-1, 0, 1, 2, 3]) {
        context = {frameStripMoving: moving, swordReadyNearEnemy: ready,
          now: Math.max(0, phase + .1) * 1000 / STRIPS[0].fps,
          recoilProgress: phase < 0 ? 0 : 1, recoilPhase: (phase + .1) / 4,
          recoilWeaponKind: WEAPON_KIND.WARRIOR_SWORD};
        const {strip} = _experimentalRiflemanFrameStrip.call(renderer, entity, context);
        const frame = frameStripFrameIndex(strip, entity, context);
        const shadow = frameStripShadowOverrides(renderer, [entity], new Map(), {}, new Map()).get(entity.id);
        assert.deepEqual(shadow.volumes, strip.shadowVolumesByFrame[frame]);
        const expectedFacing = phase >= 0 || !moving ? weaponFacing : facing;
        assert(Math.abs(shadow.facing - expectedFacing) < 1e-12,
          'model shadow uses the same discrete heading as the selected sprite');
      }
    }
  }
}
console.log('Sword Disciple model shadows: all160 body/pose matches,11-part budget, model provenance and no foot circles passed');
