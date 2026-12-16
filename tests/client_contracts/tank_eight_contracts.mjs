import assert from 'node:assert/strict';
import { sampleWeaponRecoilCycle } from '../../client/src/weapon_recoil_cycle.js';
import { _experimentalTankFrameStrip } from '../../client/src/renderer/experimental_graphics.js';
import { createRigRenderContext } from '../../client/src/renderer/rigs/animation.js';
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
for (const kind of ['worker', 'anti_tank_gun', 'mortar_team']) {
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
  const yProjection = Math.sin(55 * Math.PI / 180);
  assert(Math.abs(recoilingOffset.x - offset.x + 3 * Math.cos(e.weaponFacing)) < 1e-10);
  assert(Math.abs(recoilingOffset.y - offset.y + 3 * Math.sin(e.weaponFacing) * yProjection) < 1e-10);
  const restingHullY = instance.sprite.y;
  renderFrameStripUnit(harness, e, strip, texture,
    { poolName: 'units', layerName: 'units', renderContext: recoilContext });
  const turret = instance.tankTurret.sprite;
  const recoilingMuzzle = tankEightMuzzle(strip, e, 'tank_cannon', 1.25, recoilContext);
  const [muzzleX, muzzleY] = strip.muzzleOffsets[weapon];
  const localX = muzzleX / strip.worldScale;
  const localY = muzzleY / strip.worldScale + strip.frameOrigins[count + weapon][1] - strip.frameHeight * strip.anchorY;
  const gunTipX = turret.x + localX * turret.scaleX * Math.cos(turret.skew.y);
  const gunTipY = turret.y + localX * turret.scaleX * Math.sin(turret.skew.y) + localY * turret.scaleY;
  assert(Math.abs(recoilingMuzzle.x - e.x - gunTipX * 1.25) < 1e-10);
  assert(Math.abs(recoilingMuzzle.y - e.y - gunTipY * 1.25) < 1e-10,
    'muzzle stays on the turret through the whole-tank rock');
  assert.equal(instance.sprite.skew.y, turret.skew.y, 'hull and turret rock together');
  assert(Math.abs(Math.tan(instance.sprite.skew.y) + 0.07 * Math.cos(e.weaponFacing)) < 1e-10);
  assert.equal(instance.sprite.scaleY, turret.scaleY);
  assert.notEqual(instance.sprite.y, restingHullY);
  assert.equal(instance.container.y, e.y, 'the world anchor stays fixed');
  renderFrameStripUnit(harness, e, strip, texture,
    { poolName: 'units', layerName: 'units', renderContext: { recoilWeaponKind: 'tank_coax', recoilProgress: 1 } });
  assert.equal(instance.sprite.skew.y, 0, 'hull settles after a cannon shot');
  assert.equal(instance.sprite.y, restingHullY);
  assert.equal(instance.sprite.scaleY, strip.worldScale);
  const coax = tankEightTurretOffset(strip, e, { recoilWeaponKind: 'tank_coax', recoilProgress: 1 });
  assert.deepEqual(coax, offset, 'coax cannot recoil the entire turret');
}
const eastTank = { id: 1, kind: 'tank', x: 100, y: 200, facing: 0, weaponFacing: 0 };
function cannonContextAt(elapsed) {
  const cycle = sampleWeaponRecoilCycle('tank', elapsed, 'tank_cannon');
  return createRigRenderContext(eastTank, {
    now: elapsed,
    state: {
      weaponRecoil: (_id, _kind, _now, weapon) => weapon === 'tank_coax' ? 0 : cycle.progress,
      weaponRecoilPhase: (_id, _kind, _now, weapon) => weapon === 'tank_coax' ? 0 : cycle.phase,
      weaponRecoilKind: () => cycle.active ? 'tank_cannon' : undefined,
    },
  });
}
const restOffset = tankEightTurretOffset(strip, eastTank);
const halfway = cannonContextAt(650);
assert.equal(halfway.recoilProgress, 0, 'the hull has settled after 650 ms');
assert(tankEightTurretOffset(strip, eastTank, halfway).x < restOffset.x, 'the turret is still returning');
assert.deepEqual(tankEightTurretOffset(strip, eastTank, cannonContextAt(1300)), restOffset,
  'the turret settles after 1300 ms');
const child = instance.tankTurret.sprite;
instance.destroy();
assert.equal(child.destroyed, true);
assert.equal(instance.tankTurret, null);
console.log('sixteen-direction tank contracts passed');
