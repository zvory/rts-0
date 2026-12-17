import { infantrySpriteTuning } from '../../client/src/config.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { STRIP as selectedStrip } from '../../client/src/renderer/rigs/rifleman_sixteen_metadata.js';
import { STRIP as strip } from '../../client/src/renderer/rigs/rifleman_c_eight_metadata.js';
import { frameStripFrameIndex, renderFrameStripUnit } from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import { _experimentalRiflemanFrameStrip } from '../../client/src/renderer/experimental_graphics.js';
import { frameStripShadowOverrides } from '../../client/src/renderer/frame_strip_shadow_overrides.js';
import { _drawMuzzleFlashes } from '../../client/src/renderer/muzzle_feedback.js';
import { RecordingGraphics, installFakePixi } from './pixi_fakes.mjs';
import {infantryFrameAlignmentY,infantryGroundAnchor} from '../../client/src/renderer/rigs/infantry_ground_alignment.js';
import { Renderer } from '../../client/src/renderer/index.js';
import { composeTeamPaintRgba } from '../../client/src/renderer/rigs/team_paint.js';
import { createInspectionPngPixiFactory, FakeContainer } from '../helpers/rig_inspection_pixi.mjs';
await import('../rifleman_alpha_contracts.mjs');

const renderer = { _experimentalGraphicsEnabled: true, _visualFrameStripTextureFor: () => ({}) };
const routedStrip = _experimentalRiflemanFrameStrip.call(renderer).strip;
assert.equal(routedStrip.image, selectedStrip.image, 'opt-in selects the approved artwork');
assert.equal(routedStrip.worldScale, selectedStrip.worldScale * (0.7 * 1.1 * infantrySpriteTuning('rifleman').size), 'directional Rifleman uses the tuned sprite scale');
assert.equal(_experimentalRiflemanFrameStrip.call(renderer).strip, routedStrip, 'calibrated metadata is cached');
renderer._experimentalGraphicsEnabled = false;
assert.equal(_experimentalRiflemanFrameStrip.call(renderer), null, 'opt-out restores the normal route');
assert.equal(strip.groundContactShadow, false);
// Shadows run before the body refreshes _unitRenderContexts. Launcher recovery
// must use current recoil when entering and leaving the spent-launcher route.
const launcher = { id: 2, kind: 'panzerfaust', panzerfaustLoaded: false };
for (const recovering of [true, false]) {
  const recovery = { recoilWeaponKind: 'panzerfaust_loaded_shot', recoilProgress: 1 };
  const shadowRenderer = {
    _experimentalGraphicsEnabled: true,
    _visualFrameStripTextureFor: () => ({}),
    _experimentalRiflemanFrameStrip,
    _unitRenderContexts: new Map([[launcher.id, recovering ? {} : recovery]]),
    _rigRenderContextFor: () => ({ now: 300, ...(recovering ? recovery : {}) }),
    _frameStripMovementVisual: () => ({ moving: false }),
  };
  const shadows = frameStripShadowOverrides(shadowRenderer, [launcher], new Map(), {}, {});
  assert.equal(shadows.has(launcher.id), false, 'approved Panzerfaust retains the reviewed generic shadow for loaded and spent poses');
}
const subject = { id: 1, kind: 'rifleman', x: 100, y: 200, facing: 0, weaponFacing: 0 };
const all = new Set();
for (let d = 0; d < 8; d++) {
  subject.facing = Math.PI / 2 + d * Math.PI / 4;
  subject.weaponFacing = subject.facing + Math.PI;
  const weaponDirection = (d + 4) % 8;
  for (const hz of [60, 144, 240]) {
    const run = new Set(), idle = new Set(), fire = new Set(), instance = {};
    for (let t = 0; t < 2200; t += 1000 / hz) {
      const frame = frameStripFrameIndex(strip, subject, { now: t, frameStripMoving: true }, instance);
      assert.equal(Math.floor((frame - 32) / 8), d, 'locomotion uses body bearing');
      run.add(frame); all.add(frame);
      const standing = frameStripFrameIndex(strip, subject, { now: t, frameStripMoving: false }, {});
      assert.equal(Math.floor(standing / 4), weaponDirection, 'idle uses stationary weapon bearing');
      idle.add(standing); all.add(standing);
    }
    assert.equal(run.size, 8); assert.equal(idle.size, 1);
    const shot = {};
    for (let t = 0; t < 1100; t += 1000 / hz) {
      const frame = frameStripFrameIndex(strip, { ...subject, targetId: 2 }, {
        now: t, frameStripMoving: false, recoilProgress: t < 420 ? 1 : 0,
        recoilPhase: t / 420, recoilWeaponKind: 'rifleman_rifle',
      }, shot);
      assert.equal(Math.floor((frame - 96) / 8), weaponDirection);
      fire.add(frame); all.add(frame);
    }
    assert.equal(fire.size, 8);
    assert.equal(frameStripFrameIndex(strip, { ...subject, targetId: 2 }, { now: 2000 }, shot), 96 + weaponDirection * 8);
    assert.equal(frameStripFrameIndex(strip, subject, { now: 2000, occupiedTrench: true, frameStripMoving: true }, {}),
      96 + weaponDirection * 8, 'trench aim overrides lingering movement');
  }
}
assert.equal(all.size, 136, 'idle holds one pose per heading; movement and firing retain all phases');

const harness = { _liveRigPools: { units: new Map() }, _seen: { units: new Set() },
  layers: { units: new FakeContainer() }, _rigPixiFactory: createInspectionPngPixiFactory() };
for (const frame of all) {
  const bounds = strip.poseGeometry.frameBounds[frame], origin = strip.frameOrigins[frame];
  assert(bounds.width > 0 && bounds.height > 0);
  assert(bounds.x > 0 && bounds.y > 0 && bounds.x + bounds.width < 128 && bounds.y + bounds.height < 128);
  assert.equal(strip.shadowVolumesByFrame[frame].length, 13);
  assert(strip.shadowVolumesByFrame[frame].every(v => [...v.center, ...v.size, v.yaw, v.pitch].every(Number.isFinite)));
  assert(Object.values(strip.poseGeometry.muzzleByFrame[frame]).every(Number.isFinite));
  assert(origin.every(Number.isFinite));
}
// Actual rig envelopes include per-cell origin shifts and the trench offset.
for (const occupiedTrench of [false, true]) for (let d = 0; d < 8; d++) {
  subject.facing = subject.weaponFacing = Math.PI / 2 + d * Math.PI / 4;
  const instance = renderFrameStripUnit(harness, subject, strip, {}, {
    poolName: 'units', layerName: 'units', renderContext: { now: 300, occupiedTrench, frameStripMoving: false },
  });
  const frame = instance._frameIndex;
  const expected = infantryGroundAnchor(subject,{occupiedTrench}).y + ((strip.poseGeometry.frameBounds[frame].y - strip.frameOrigins[frame][1]) * strip.worldScale
    + infantryFrameAlignmentY(strip,frame,{occupiedTrench}) + (occupiedTrench ? 15 : 0)) * (occupiedTrench ? .85 : 1);
  assert(Math.abs(instance.visualTopY - expected) < 1e-8, 'HP envelope follows the rendered sprite');
  assert.equal(Boolean(instance.sprite.mask), occupiedTrench);
  const shadows = frameStripShadowOverrides({
    _experimentalRiflemanFrameStrip: () => ({ strip }),
    _rigRenderContextFor: () => ({ now: 300, occupiedTrench }),
    _frameStripMovementVisual: () => ({ moving: false }),
  }, [subject], new Map(), {}, {});
  assert.equal(shadows.get(subject.id).facing, subject.facing);
  assert.equal(shadows.get(subject.id).volumes.length, 13);
}
for (const instance of harness._liveRigPools.units.values()) instance.destroy();

const asset = new URL('../../client/assets/rigs/rifleman-c-eight-cartoon-v1/generated/', import.meta.url);
const read = name => PNG.sync.read(fs.readFileSync(new URL(name + '.png', asset)));
const fixed = read('fixed'), paint = read('paint'), neutral = read('neutral');
assert(fixed.width <= 2048 && fixed.height <= 2048);
for (const color of [0xffffff, 0x0072b2, 0xd55e00]) {
  const rgba = composeTeamPaintRgba(fixed.data, paint.data, color);
  for (let i = 3; i < rgba.length; i += 4) assert.equal(rgba[i], neutral.data[i], 'palettes preserve exact coverage');
}
console.log('Approved eight-heading Rifleman: all 160 cells, 60/144/240Hz movement, firing, trench/HP anchors, model shadows and palette alpha passed.');

// Native effects follow the displayed firing cell rather than an old sixteen-heading origin.
for (const frame of [97, 113, 137, 153]) {
  const g = new RecordingGraphics();
  const attacker = { ...subject, shotReveal: false };
  _drawMuzzleFlashes.call({
    visualNow: () => 350, _feedbackGfx: g,
    _experimentalRiflemanFrameStrip: () => ({ strip }),
    _liveRigPools: { liveUnitRigs: new Map([[attacker.id, { _frameIndex: frame }]]) },
  }, { entityById: () => attacker, liveMuzzleFlashes: () => [{ from: attacker.id, createdAt: 350, weaponKind: 'rifleman_rifle' }] });
  const [flash] = g.calls.filter(call => call[0] === 'drawCircle');
  assert.equal(flash[1], attacker.x + strip.poseGeometry.muzzleByFrame[frame].x);
  assert(Math.abs(flash[2] - (infantryGroundAnchor(attacker).y + strip.poseGeometry.muzzleByFrame[frame].y + infantryFrameAlignmentY(strip,frame))) < 1e-8);
}

// Opt-in removes a pre-existing legacy ellipse, including without detailed shadows.
{
  const restore = installFakePixi();
  try {
    const parent = { clientWidth: 640, clientHeight: 480,
      appendChild(view) { view.parentNode = this; }, removeChild(view) { view.parentNode = null; } };
    const renderer = await Renderer.create(parent);
    renderer._map = { tileSize: 32 };
    const texture = PIXI.Texture.from('rifleman-eight-test');
    renderer._liveFrameStripTextures.set('rifleman', texture);
    const state = { playerId: 1, selection: new Set(), resources: {} };
    renderer._drawUnit(subject, new Map(), state);
    assert(renderer._liveRigPools.liveUnitRigShadows.has(subject.id));
    renderer._experimentalGraphicsEnabled = true;
    renderer._experimentalRiflemanFrameStrip = () => ({ strip, texture });
    renderer._drawUnit(subject, new Map(), state);
    assert.equal(renderer._liveRigPools.liveUnitRigShadows.has(subject.id), false, 'no legacy foot oval remains');
    renderer.destroy();
  } finally { restore(); }
}
