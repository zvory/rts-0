import assert from "node:assert/strict";
import { VEHICLE_HULLS } from "../../client/src/config.js";
import { GameState } from "../../client/src/state.js";
import * as T from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { EVENT, KIND, SETUP, STATE, WEAPON_KIND } from "../../client/src/protocol.js";
import { VisualEffectBuffers } from "../../client/src/state_visual_effects.js";
import { VehicleHits } from "../../client/src/state_vehicle_hits.js";
import { damageTier } from "../../client/src/renderer/vehicle_damage.js";
import { VehicleExhaust } from "../../client/src/renderer/vehicle_exhaust.js";
import { build as tank } from "../../client/src/renderer/kj_tank.js";
import { build as scout } from "../../client/src/renderer/kj_scout_car.js";

const victim = { id: 2, kind: KIND.TANK, x: 140, y: 100, facing: 0, hp: 122, maxHp: 292 };
const gun = { id: 1, kind: KIND.ANTI_TANK_GUN, x: 0, y: 100 };
const attack = { e: EVENT.ATTACK, from: 1, to: 2, weaponKind: WEAPON_KIND.ANTI_TANK_GUN, toPos: [140, 100] };
const lookup = id => id === 1 ? gun : victim;
const effects = new VisualEffectBuffers();
effects.applySnapshotEvents([attack], 0, lookup);
const hits = effects.vehicleHits;
assert.equal(hits.sample(victim, 65), 0, "no early scorch");
const rear = hits.sample(victim, 67);
assert.equal(rear & 127, 64 + 28, "explosive mark at rear center");
assert.equal(hits.sample({ ...victim, facing: 1, x: 250 }, 100), rear, "contact stays on the same plate");
const miss = new VisualEffectBuffers();
miss.applySnapshotEvents([attack, { e: EVENT.MISS, to: 2 }], 0, lookup);
assert.equal(miss.vehicleHits.sample(victim, 1000), 0);
const rocket = new VisualEffectBuffers();
rocket.addPanzerfaustShot({ fromX: 140, fromY: 250, toX: 140, toY: 100 }, 0, victim);
rocket.addPanzerfaustImpact({ x: 140, y: 100 }, 500, lookup);
assert.equal(rocket.vehicleHits.sample(victim, 500) & 127, 64 + 6, "near side hit");
// Two central hits land high and one low. The turret turns while the
// first shot travels, then the crater keeps its turret-local position.
{
  const tank = { ...victim, id: 3, weaponFacing: 0 };
  const impacts = new VehicleHits();
  const near = { x: 140, y: 113, normal: Math.PI / 2 };
  const corner = { x: 167, y: 113, normal: Math.PI / 2 };
  assert.equal(impacts.turretContact(tank, corner), corner);
  assert.equal(impacts.turretContact({ ...tank, kind: KIND.SCOUT_CAR }, near), near);
  for (let i = 0; i < 3; i++) {
    const hit = impacts.turretContact(tank, near);
    assert.equal(!!hit.turret, i < 2);
    impacts.add(tank, hit, 100 + i, true);
  }
  const front = impacts.sample({ ...tank, weaponFacing: Math.PI / 2 }, 100);
  assert.ok((front & 63) >= 57);
  assert.equal(impacts.sample(tank, 100), front);
  assert.ok((impacts.sample(tank, 101) & 63) <= 48);
  assert.equal(impacts.sample(tank, 102) & 63, 6);
}
// The wheels and trails turn with the deployed gun, independently of travel.
for (const kind of [KIND.ANTI_TANK_GUN, KIND.ARTILLERY, KIND.MORTAR_TEAM]) {
  const target = { ...victim, kind, state: STATE.IDLE, setupState: SETUP.DEPLOYED,
    weaponFacing: Math.PI / 2 - (kind === KIND.MORTAR_TEAM ? .03 * Math.PI : 0) };
  const effects = new VisualEffectBuffers();
  const lookup = id => id === gun.id ? gun : target;
  effects.applySnapshotEvents([attack], 0, lookup);
  const shell = effects.muzzleFlashes[0].cannon;
  effects.applySnapshotEvents([{ ...attack, weaponKind: WEAPON_KIND.RIFLEMAN_RIFLE }], 100, lookup);
  const bullet = effects.muzzleFlashes[1].bulletContact;
  assert.equal(shell.toX, target.x - VEHICLE_HULLS[kind].width / 2);
  assert.equal(shell.toX, bullet.x);
  assert.equal(effects.vehicleHits.sample(target, 90) & 127, 64 + 6, kind + " shell on wheel");
  assert.equal(effects.vehicleHits.sample(target, 200) & 127, 6, kind + " bullet on wheel");
  const previous = new Map([[target.id, { ...target, hp: target.hp + 1 }]]);
  effects.vehicleHits.blast({ x: 140, y: 132, radiusTiles: 2, createdAt: 300 }, [target], previous, 32);
  assert.equal(effects.vehicleHits.sample(target, 300) & 127, 64 + 39, kind + " blast on mount");
  const packed = { ...target, state: STATE.MOVE, setupState: SETUP.PACKED };
  effects.applySnapshotEvents([attack], 400, id => id === gun.id ? gun : packed);
  assert.equal(effects.vehicleHits.sample(packed, 500) & 127, 64 + 28, kind + " packed rear");
}
// Server MG rays stop at collision clearance, sometimes short of the armor.
for (const [kind, radius] of [
  [KIND.SCOUT_CAR, 11.8], [KIND.COMMAND_CAR, 10.2], [KIND.ROCKET_LAUNCHER, 14.4],
  [KIND.ANTI_TANK_GUN, 13], [KIND.MORTAR_TEAM, 15.6], [KIND.ARTILLERY, 11.925],
]) {
  const target = { ...victim, kind, state: STATE.MOVE };
  const shot = { ...attack, weaponKind: WEAPON_KIND.MACHINE_GUNNER_MG,
    shotOrigin: [140, 240], toPos: [140, 100 + radius] };
  const effects = new VisualEffectBuffers();
  effects.applySnapshotEvents([shot], 0, () => target);
  const contact = effects.muzzleFlashes[0].bulletContact;
  assert.equal(contact.y, 100 + VEHICLE_HULLS[kind].width / 2 - 6, kind + " visible flank");
  assert.equal(effects.vehicleHits.sample(target, contact.durationMs) & 127, 6);
  effects.applySnapshotEvents([shot], 100, () => ({ ...target, y: 50 }));
  assert.equal(effects.muzzleFlashes[1].bulletContact, undefined, "target moved away");
}
{
  const target = { ...victim, kind: KIND.ANTI_TANK_GUN };
  const effects = new VisualEffectBuffers();
  effects.applySnapshotEvents([{ ...attack, weaponKind: WEAPON_KIND.MACHINE_GUNNER_MG,
    shotOrigin: [0, 112.5], toPos: [140 - Math.sqrt(13 ** 2 - 12.5 ** 2), 112.5] }], 0, () => target);
  assert.equal(effects.muzzleFlashes[0].bulletContact, undefined, "ray grazes padding only");
}
const bullets = new VisualEffectBuffers();
bullets.applySnapshotEvents([{ ...attack, weaponKind: WEAPON_KIND.SCOUT_CAR_MG,
  shotOrigin: [275, 100], toPos: [165, 100] }], 0, lookup);
const bullet = bullets.muzzleFlashes[0].bulletContact;
const arrival = Math.hypot(275 - bullet.x, 100 - bullet.y) / 2.7;
assert.equal(bullet.durationMs, arrival);
assert.equal(bullets.vehicleHits.sample(victim, arrival - .01), 0);
assert.equal(bullets.vehicleHits.sample(victim, arrival) & 127, 39, "dent arrives with the sparks");
assert.equal(bullets.vehicleHits.sample(victim, 60) & 127, 39, "front bullet dent");
for (let n = 0; n < 80; n++) {
  hits.add(victim, { x: 172, y: 76 + n % 36 }, 200 + n, false);
  hits.sample(victim, 200 + n);
}
assert.equal((hits.sample(victim, 300) >> 14) & 127, rear & 127, "a burst retains the crater");
hits.prune(new Map([[2, { ...victim, shotReveal: true }]]));
assert.equal(hits.sample(victim, 300), 0, "lose history across fog");
// Just either side of the same corner must select distinct armor plates.
for (const [x, y, face] of [[32, 19, 0], [32, -19, 1], [-32.5, 18.9, 2], [32.5, 18.9, 3]]) {
  const corner = new VehicleHits();
  corner.add(victim, { x: victim.x + x, y: victim.y + y - 6 }, 0, true);
  assert.equal(Math.floor(((corner.sample(victim, 0) & 63) - 1) / 11), face);
}
const blast = new VehicleHits();
const current = new Map([[2, victim]]);
const full = new Map([[2, { ...victim, hp: 292 }]]);
const impact = { x: 140, y: 132, radiusTiles: 2, createdAt: 100 };
blast.blast(impact, [victim], current, 32);
assert.equal(blast.sample(victim, 200), 0, "nearby blast without damage");
for (const flag of ["aboveFogReveal", "shotReveal", "visionOnly"]) {
  blast.blast(impact, [victim], new Map([[2, { ...full.get(2), [flag]: true }]]), 32);
  assert.equal(blast.sample(victim, 200), 0, "no blast inferred across " + flag);
}
blast.blast(impact, [victim], full, 32);
assert.equal(blast.sample(victim, 200) & 127, 64 + 6);
blast.prune(full, current);
assert.equal(blast.records.size, 0, "repair clears scars");
assert.deepEqual([100, 80, 55, 25, 0].map(hp => damageTier({ ...victim, maxHp: 100, hp })), [0,1,2,3,0]);
const smoke = new VehicleExhaust(null, null);
let emitted = 0;
smoke.puff = () => emitted++;
smoke.update([victim], [], 125, (_, p) => p);
assert.equal(emitted, 4);
emitted = 0;
smoke.update([{ ...victim, hp: 20 }], [], 140, (_, p) => p);
assert.equal(emitted, 5);
for (const [build, kind] of [[tank, KIND.TANK], [scout, KIND.SCOUT_CAR]]) {
  const model = build(T, kind);
  const faces = new Set();
  model.root.traverse(part => {
    const { hullPoint, normal } = part.geometry?.attributes ?? {};
    if (!hullPoint) return;
    for (let i = 0; i < hullPoint.count; i += 3) {
      const face = Math.round(hullPoint.getX(i) / 6);
      for (let j = i; j < i + 3; ++j) {
        assert.ok(Math.round(hullPoint.getX(j) / 6) === face, "triangle stays on one strip");
        if (normal.getY(j) > .65) assert.ok(face < 0, "roof cannot take a direct crater");
      }
      if (face < 0) continue;
      const outward = [ -normal.getX(i), normal.getX(i), -normal.getZ(i), normal.getZ(i) ];
      assert.ok(outward[face % 4] > 0, "mark faces the incoming fire");
      faces.add(face);
    }
  });
  assert.deepEqual(faces, new Set(kind === KIND.TANK ? [0,1,2,3,4,5,6,7] : [0,1,2,3]));
  const pose = wear => {
    model.update({ wear, hitSide: -1 });
    const panels = [];
    model.root.traverse(p => {
      if (p.userData.hullPanel) panels.push([p.visible, ...p.position.toArray(), ...p.quaternion.toArray()]);
    });
    return panels;
  };
  const clean = pose(0);
  assert.notDeepEqual(pose(2), clean, kind + " bends panels");
  assert.ok(pose(3).some(([visible]) => !visible), kind + " sheds parts");
  assert.deepEqual(pose(0), clean, kind + " next instance resets the scratch rig");
}

// Sample at presentation time even if no new snapshot arrived at impact.
{
  const game = new GameState({
    playerId: 1, tick: 0,
    map: { width: 8, height: 8, tileSize: 32, terrain: new Array(64).fill(0), resources: [] },
    players: [{ id: 1, name: "A", color: "#ff0000" }, { id: 2, name: "B", color: "#0000ff" }],
  });
  let now = 500;
  game.setRenderClock({ now: () => now });
  const vehicle = { ...victim, owner: 1 };
  game.applySnapshot({ tick: 1, entities: [vehicle, { ...gun, owner: 2 }], events: [attack] });
  assert.equal(game.entitiesInterpolated(1)[0].vehicleHits, undefined);
  now += 100;
  const frame = game.entityVariants(1);
  assert.equal(frame.interpolatedEntities[0].vehicleHits & 127, 92);
  assert.equal(frame.authoritativeEntities[0].vehicleHits, undefined);
  assert.equal(vehicle.vehicleHits, undefined);
  game.applySnapshot({ tick: 2, entities: [], events: [] });
  game.applySnapshot({ tick: 3, entities: [vehicle], events: [] });
  assert.equal(game.entityById(2).vehicleHits, undefined);
}

// Cover the same vehicle set as the simulation's ground selection bodies.
{
  const { isVehicleBodyKind } = await import("../../client/src/input/placement.js");
  const { mergeGeometries } = await import("../../client/assets/experiments/rifleman-live-3d/three/utils/BufferGeometryUtils.js");
  assert.deepEqual(new Set(Object.keys(VEHICLE_HULLS)), new Set(Object.values(KIND).filter(isVehicleBodyKind)));
  const motors = [KIND.TANK, KIND.SCOUT_CAR, KIND.COMMAND_CAR, KIND.ROCKET_LAUNCHER];
  for (const kind of Object.keys(VEHICLE_HULLS)) {
    const target = { ...victim, kind, hp: 20, maxHp: 100 };
    const effects = new VisualEffectBuffers();
    effects.applySnapshotEvents([{ ...attack, weaponKind: WEAPON_KIND.RIFLEMAN_RIFLE,
      shotOrigin: [140, 240] }], 0, id => id === 2 ? target : gun);
    assert.equal(effects.vehicleHits.sample(target, 500) & 127, 6, kind + " flank");
    assert.equal(damageTier(target), 3);
    assert.equal(damageTier({ ...target, shotReveal: true }), 0);
    const exhaust = new VehicleExhaust(null, null);
    let puffs = 0;
    exhaust.puff = () => puffs++;
    exhaust.update([target], [], 0, (_, p) => p);
    assert.equal(puffs, motors.includes(kind) ? 5 : 0, kind + " smoke");
    const { build } = await import("../../client/src/renderer/kj_" + kind + ".js");
    const model = build(T, kind, mergeGeometries);
    const faces = new Set();
    const flanks = [[], []];
    model.root.traverse(node => {
      const uv = node.geometry?.attributes.hullPoint;
      if (!uv) return;
      assert.equal(uv.count, node.geometry.attributes.position.count);
      for (let i = 0; i < uv.count; ++i) {
        assert.ok(Number.isFinite(uv.getX(i)) && Number.isFinite(uv.getY(i)));
        const face = Math.round(uv.getX(i) / 6);
        if (face >= 0 && face < 4) faces.add(face);
        if (face === 0 || face === 1) flanks[face].push(uv.getX(i) - 6 * face);
      }
    });
    assert.deepEqual(faces, new Set([0,1,2,3]), kind + " four directions");
    if (!motors.includes(kind)) {
      for (const strip of flanks) {
        assert.ok(Math.min(...strip) <= -1.55 && Math.max(...strip) >= 1.55,
          kind + " wheel spans both outer flank cells");
      }
    }
    const pose = params => {
      model.update(params);
      const result = [];
      model.root.traverse(p => result.push(p.visible, ...p.position.toArray(), ...p.quaternion.toArray()));
      return result;
    };
    const clean = pose({});
    const left = pose({ wear: 2, hitSide: -1 });
    assert.notDeepEqual(left, clean, kind + " deformation");
    assert.notDeepEqual(pose({ wear: 2, hitSide: 1 }), left, kind + " side");
    assert.notDeepEqual(pose({ wear: 3, hitSide: -1 }), left, kind + " critical");
    assert.deepEqual(pose({}), clean, kind + " reused rig");
  }
}
