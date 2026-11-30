import assert from 'node:assert/strict';
import { _experimentalTankFrameStrip } from '../../client/src/renderer/experimental_graphics.js';
import { TANK_EIGHT_STRIP as strip } from '../../client/src/renderer/rigs/tank_eight_metadata.js';
import { tankEightDirection, tankEightMuzzle, tankEightTurretOffset } from '../../client/src/renderer/rigs/tank_eight_animation.js';
import { renderFrameStripUnit, frameStripFrameIndex, frameStripVisualFacing } from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import { createInspectionPngPixiFactory, FakeContainer } from '../helpers/rig_inspection_pixi.mjs';

assert.equal(frameStripVisualFacing({ facing: 0.7 }), 0.7, 'entity-only facing retains its null-strip fallback');

let loads = 0;
const state = { _experimentalGraphicsEnabled: false,
  _visualFrameStripTextureFor() { loads++; return { source: {} }; } };
assert.equal(_experimentalTankFrameStrip.call(state, { kind: 'tank' }), null);
assert.equal(loads, 0);
state._experimentalGraphicsEnabled = true;
for (const kind of ['worker', 'command_car', 'anti_tank_gun', 'mortar_team', 'rocket_launcher']) {
  assert.equal(_experimentalTankFrameStrip.call(state, { kind }), null, 'archived paired units stay inactive');
}
assert.equal(loads, 0);
assert.equal(_experimentalTankFrameStrip.call(state, { kind: 'scout_car' }).strip.unit, 'scout_car');
assert.equal(_experimentalTankFrameStrip.call(state, { kind: 'tank' }).strip, strip);
state._visualFrameStripTextureFor = () => null;
assert.equal(_experimentalTankFrameStrip.call(state, { kind: 'tank' }), null, 'pending atlas retains normal art');
const harness = { _liveRigPools: { units: new Map() }, _seen: { units: new Set() },
  layers: { units: new FakeContainer() }, _rigPixiFactory: createInspectionPngPixiFactory() };
const texture = { source: {} };
const count = strip.directional.directionCount;
let instance;
for (let hull = 0; hull < count; hull++) for (let weapon = 0; weapon < count; weapon++) {
  const e = { id: 1, kind: 'tank', x: 100, y: 200,
    facing: -Math.PI / 2 + hull * Math.PI * 2 / count, weaponFacing: -Math.PI / 2 + weapon * Math.PI * 2 / count };
  assert.equal(frameStripFrameIndex(strip, e), hull);
  assert.equal(tankEightDirection(e.facing + Math.PI * 4, count), hull);
  instance = renderFrameStripUnit(harness, e, strip, texture,
    { poolName: 'units', layerName: 'units', renderContext: { teamColor: 0x0072b2 } });
  assert.equal(instance.sprite.texture, instance.frameTextures[hull]);
  assert.equal(instance.tankTurret.sprite.texture, instance.frameTextures[count + weapon]);
  assert.equal(instance.container.children.length, 3, 'hull, contact shadow and one reused turret');
  assert(Number.isFinite(instance.visualTopY));
  const offset = tankEightTurretOffset(strip, e);
  const point = tankEightMuzzle(strip, e, 'tank_cannon');
  assert(Number.isFinite(point.x) && Number.isFinite(point.y));
  if (hull === weapon) assert.equal(offset.x, 0, 'shared-heading attachments retain their common pivot');
  const recoilContext = { recoilWeaponKind: 'tank_cannon', recoilProgress: 1 };
  const recoilingOffset = tankEightTurretOffset(strip, e, recoilContext);
  const recoilingMuzzle = tankEightMuzzle(strip, e, 'tank_cannon', 1.25, recoilContext);
  const restingMuzzle = tankEightMuzzle(strip, e, 'tank_cannon', 1.25);
  for (const axis of ['x', 'y']) {
    assert(Math.abs(recoilingMuzzle[axis] - restingMuzzle[axis]
      - (recoilingOffset[axis] - offset[axis]) * 1.25) < 1e-10,
    'muzzle and turret share recoil and visual scale');
  }
  const coax = tankEightTurretOffset(strip, e, { recoilWeaponKind: 'tank_coax', recoilProgress: 1 });
  assert.deepEqual(coax, offset, 'coax cannot recoil the entire turret');
}
const child = instance.tankTurret.sprite;
instance.destroy();
assert.equal(child.destroyed, true);
assert.equal(instance.tankTurret, null);
console.log('sixteen-direction tank contracts passed');
