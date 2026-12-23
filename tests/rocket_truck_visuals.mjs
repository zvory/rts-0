import assert from 'node:assert/strict';
import { decodeServerMessage, COMPACT_SNAPSHOT_VERSION } from '../client/src/protocol.js';
import { RocketTruckVisuals, rocketFlightPose, rocketRackSlot, ROCKET_COUNT } from '../client/src/renderer/rocket_truck_visuals.js';
import { VisualEffectBuffers } from '../client/src/state_visual_effects.js';
import { KIND } from '../client/src/protocol.js';
import { lightenColor } from '../client/src/renderer/shared.js';
import { RecordingGraphics } from './client_contracts/pixi_fakes.mjs';
import { PRESENTATION_ENTITY_FIELDS } from '../client/src/presentation/entity_snapshot.js';
const slots = Array.from({length: ROCKET_COUNT}, (_, i) => rocketRackSlot(i));
assert.equal(new Set(slots.map(p => `${p.x},${p.y}`)).size, 18);
assert.ok(slots.every(p => p.x < 0 && p.x > -29 && Math.abs(p.y) < 10));
assert.ok(PRESENTATION_ENTITY_FIELDS.includes('rocketRackCount'));
const effects = new VisualEffectBuffers();
const event = {e:'mortarLaunch',from:42,fromX:100,fromY:200,toX:600,toY:300,delayTicks:30,rocket:true};
effects.applySnapshotEvents([event], 1000, () => ({owner:2,facing:Math.PI/4}));
const shot = effects.mortarShells[0];
assert.equal(shot.owner, 2);
assert.equal(shot.facing, Math.PI/4);
assert.equal(shot.from, 42);
const start = rocketFlightPose(shot, 1000);
assert.deepEqual({x:start.x,y:start.y}, {x:100,y:200});
const middle=rocketFlightPose(shot,1500),end=rocketFlightPose(shot,2000);
assert.ok(Number.isFinite(middle.x)&&Number.isFinite(middle.y));
assert.ok(middle.y<250,'flight rises above its straight ground interpolation');
assert.deepEqual({x:end.x,y:end.y},{x:600,y:300});
effects.addMortarImpact({x:600,y:300,rocket:true},2000);
assert.equal(effects.mortarShells.length, 0);
console.log('Rocket rack slots, presentation field, detached tint identity, launch pose and impact cleanup passed');

{
  const buffers = new VisualEffectBuffers();
  buffers.addMortarLaunch({...event, rocket:false}, 1000);
  buffers.addMortarLaunch({...event, rocket:false, from:43}, 1200);
  buffers.addMortarImpact({x:600,y:300}, 1940);
  assert.equal(buffers.liveMortarShells(1999).length, 2);
  assert.equal(buffers.liveMortarImpacts(1999).length, 0);
  assert.deepEqual(buffers.liveMortarShells(2000).map(f => f.from), [43]);
  assert.equal(buffers.liveMortarImpacts(2000)[0].createdAt, 2000);
  assert.equal(buffers.liveMortarTargets(2000).length, 1);
  assert.equal(buffers.liveMortarShells(2250).length, 1);
  buffers.addMortarImpact({x:600,y:300}, 2250);
  assert.equal(buffers.liveMortarShells(2250).length, 0);
  assert.equal(buffers.liveMortarImpacts(2250)[1].createdAt, 2250);
}

{
  const buffers = new VisualEffectBuffers();
  buffers.applySnapshotEvents([{...event, rocket:false}, {...event, from:43}], 1000);
  buffers.addMortarImpact({x:600, y:300, rocket:true}, 1900);
  assert.deepEqual(buffers.liveMortarTargets(1900).map(t => t.rocket), [false],
    'a simultaneous rocket cannot retire a mortar marker with the same visual seed');
  assert.equal(buffers.liveMortarImpacts(1900).length, 1, 'rocket impacts remain immediate');
}

{
  const buffers = new VisualEffectBuffers();
  const warning = {e:'mortarWarning', x:600, y:300, radiusTiles:2, delayTicks:47};
  buffers.applySnapshotEvents([warning], 1000);
  buffers.addMortarImpact({...warning, rocket:true}, 1100);
  assert.equal(buffers.liveMortarTargets(1100).length, 1, 'a rocket cannot consume an enemy mortar warning');
  buffers.addMortarImpact(warning, 1200);
  assert.equal(buffers.liveMortarTargets(1200).length, 0);
  assert.equal(buffers.liveMortarImpacts(1200).length, 2, 'target-only impacts have no descent to finish');
}

{
  const buffers = new VisualEffectBuffers();
  buffers.addMortarLaunch({...event, rocket:false}, 1000);
  buffers.addMortarImpact({x:600, y:300}, 1000);
  assert.equal(buffers.liveMortarShells(1119)[0].durationMs, 120);
  assert.equal(buffers.liveMortarImpacts(1119).length, 0);
  assert.equal(buffers.liveMortarShells(1120).length, 0);
  assert.equal(buffers.liveMortarImpacts(1120)[0].createdAt, 1120, 'batched events wait at most 120 ms');
}

for (const rocket of [false, true]) {
  const buffers = new VisualEffectBuffers();
  buffers.addMortarLaunch({...event, rocket}, 1000);
  buffers.addMortarImpact({x:600,y:300,radiusTiles:1.4}, 1200);
  assert.equal(buffers.mortarShells.length, 1, 'tank HE preserves an incoming projectile');
  assert.equal(buffers.mortarTargets.length, 1, 'tank HE preserves its target marker');
  assert.equal(buffers.liveMortarImpacts(1699).length, 1);
  assert.equal(buffers.liveMortarImpacts(1701).length, 0, 'HE impact expires after 500 ms');
  buffers.addMortarImpact({x:600,y:300,rocket}, 2000);
  assert.equal(buffers.mortarShells.length, 0, 'the projectile impact still retires its flight');
  assert.equal(buffers.mortarTargets.length, 0);
}

for (const count of [0, 7, 18]) {
  const fields = [42, 1, 27, 100, 200, 150, 150, 1];
  while (fields.length < 44) fields.push(null);
  fields[43] = count;
  const decoded = decodeServerMessage({t:'snapshot',v:COMPACT_SNAPSHOT_VERSION,s:[1,0,0,0,300],e:[fields],n:[0,0,0,0,0]});
  assert.equal(decoded.entities[0].rocketRackCount, count);
}
console.log('Compact rack-count decoder preserves loaded, partial and empty racks');

// Exercise both sprite paths with two owners, including after the launcher disappears.
class FakeSprite {
  position = { set(x, y) { this.x = x; this.y = y; } };
  destroy() { this.destroyed = true; }
}
class FakeContainer extends FakeSprite {
  children = [];
  addChild(sprite) { this.children.push(sprite); }
}
const visuals = Object.assign(Object.create(RocketTruckVisuals.prototype), {
  texture: {}, pixi: { Container: FakeContainer }, racks: new Map(), projectiles: new Map(),
  unitLayer: new FakeContainer(), projectileLayer: new FakeContainer(),
  sprite: () => new FakeSprite(),
});
const colors = new Map([[1, 0x0072b2], [2, 0xd55e00]]);
const entities = [1, 2].map(owner => ({
  id: owner, owner, kind: KIND.ROCKET_LAUNCHER, x: 100, y: owner * 100, rocketRackCount: 18,
}));
const shots = [1, 2].map(owner => ({ ...shot, owner, from: owner }));
const graphics = new RecordingGraphics();
visuals.update(entities, shots, colors, 1250, graphics);
for (const entity of entities) {
  assert.ok(visuals.racks.get(entity.id).children.every(sprite =>
    sprite.tint === lightenColor(colors.get(entity.owner), 0.18)));
}
assert.deepEqual([...visuals.projectiles.values()].map(sprite => sprite.tint),
  [...colors.values()].map(color => lightenColor(color, 0.18)));
entities[0].rocketRackCount = 7;
visuals.update(entities, shots, colors, 1300, graphics);
assert.equal(visuals.racks.get(1).children.filter(sprite => sprite.visible).length, 7);
const hiddenRack = visuals.racks.get(1);
entities[0].visionOnly = true;
visuals.update(entities, shots, colors, 1400, graphics);
assert.equal(visuals.racks.has(1), false, 'vision-only contacts must not render rack geometry');
assert.equal(hiddenRack.destroyed, true, 'a previously visible rack is removed when its body is hidden');
assert.equal(visuals.racks.has(2), true, 'ordinary visible trucks retain their racks');
entities[0].visionOnly = false;
visuals.update(entities, shots, colors, 1450, graphics);
assert.equal(visuals.racks.get(1).children.filter(sprite => sprite.visible).length, 7,
  'a revealed truck restores its current ammunition');
visuals.update([], shots, colors, 1500, graphics);
assert.equal(visuals.racks.size, 0);
assert.deepEqual([...visuals.projectiles.values()].map(sprite => sprite.tint),
  [...colors.values()].map(color => lightenColor(color, 0.18)));
visuals.update([], [], colors, 2000, graphics);
assert.equal(visuals.projectiles.size, 0);
console.log('Blue and orange rockets retain team tint on racks and in detached flight');
