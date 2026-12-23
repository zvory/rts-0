import assert from "node:assert/strict";
import * as T from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { KIND } from "../../client/src/protocol.js";
import { VisualEffectBuffers } from "../../client/src/state_visual_effects.js";
import { normalizeAuthoritativeGroundDecal } from "../../client/src/state_ground_decals.js";
import { unitFallsFor } from "../../client/src/renderer/unit_falls.js";
import { collapse, savePose } from "../../client/src/renderer/articulated_fall.js";

const shot = { e: "attack", from: 12, to: 10, reveal: { owner: 1, kind: KIND.MACHINE_GUNNER, x: 20, y: 32 } };
const death = { e: "death", id: 12 };
for (const batch of [
  [shot, death],
  [death, shot],
]) {
  const effects = new VisualEffectBuffers();
  effects.applyAttackReveals([shot, { ...shot, from: 14 }], 10);
  assert(effects.shotRevealsById.has(12));
  effects.applyAttackReveals(batch, 20);
  assert.deepEqual([...effects.shotRevealsById.keys()], [14], "only the surviving shooter leaves a reveal");
}

const calls = [];
const pose = { owner: 1, kind: KIND.WORKER, alpha: 1, draw: (_r, body, p, t) => calls.push([p.frame, t, body.container.alpha]), frame: 2 };
const instance = { lastPose: pose, container: { visible: true } };
const liveUnitRigs = new Map([[12, instance]]);
const renderer = {
  _liveRigPools: { liveUnitRigs },
  _seen: { liveUnitRigs: new Set() },
  _experimentalGraphicsEnabled: true,
  visualNow: () => 100,
};
const falls = unitFallsFor(renderer);
const workerMark = (factionId) => ({
  ...normalizeAuthoritativeGroundDecal(
    { id: 7, owner: 1, kind: KIND.WORKER, x: 100, y: 98, decalClass: "infantry" },
    { players: [{ id: 1, factionId }] },
  ),
  deathEntityId: 12,
});
const mark = workerMark("cultivators");
assert(!falls.start(workerMark("kriegsia")));
assert(!falls.start({ ...mark, owner: 2 }));
assert(!falls.start({ ...mark, kind: KIND.WARRIOR }));
assert(!falls.start({ ...mark, deathEntityId: 45 }));
assert(falls.start(mark));
renderer._seen.liveUnitRigs.add(12);
instance.lastPose = { ...pose, frame: 3 };
falls.draw(110);
assert.equal(calls.length, 0);
for (const t of [120, 620, 735, 830]) {
  renderer._seen.liveUnitRigs.clear();
  falls.draw(t);
}
assert.deepEqual(calls, [
  [3, 0, 1],
  [3, 500, 1],
  [3, 615, 0.5], // Submit opacity before choosing direct or isolated coverage.
]);
assert(!renderer._seen.liveUnitRigs.has(12));
instance.lastPose = pose;
assert(falls.start(mark));
falls.reset();
falls.draw(200);
assert.equal(calls.length, 3);
assert(!falls.start(mark));

for (const kind of ["worker", "warrior", "bow_novice", "wind_adept", "magic_adept", "war_adept"]) {
  const { build } = await import("../../client/src/renderer/kj_" + kind + ".js");
  const model = build(T, kind);
  const matrices = () => {
    model.root.updateMatrixWorld(true);
    const entries = [];
    model.root.traverseVisible((n) => {
      if (n.isMesh) entries.push(...n.matrixWorld.elements);
    });
    assert(entries.length && entries.every(Number.isFinite), kind);
    return entries;
  };
  for (const moving of [true, false]) {
    model.update({ time: 1.2, distance: 37, moving, color: 0x00aabb, shotAge: moving ? Infinity : 0.27 });
    const live = matrices();
    const capture = (age) => {
      const restore = savePose(model.root);
      collapse(T, kind, model, age);
      const out = matrices();
      restore();
      return out;
    };
    assert.deepEqual(capture(0), live);
    const middle = capture(275);
    assert.notDeepEqual(middle, live);
    assert.notDeepEqual(capture(500), middle);
    assert.deepEqual(capture(275), middle);
    assert.deepEqual(matrices(), live, kind + " restores the shared rig");
  }
}
for (const kind of [KIND.WIND_ADEPT, KIND.MAGIC_ADEPT, KIND.WAR_ADEPT]) {
  const commands = [];
  const graphics = new Proxy({}, {
    get: (_target, key) => () => { commands.push(key); return graphics; },
  });
  instance.lastPose = { owner: 1, kind, master: true };
  instance.sprite = {}; // Masters still dissolve as sprites.
  instance.dissolve = graphics;
  renderer._experimentalGraphicsEnabled = false;
  assert(falls.start({ ...mark, kind }));
  for (const now of [110, 410, 830]) {
    renderer._seen.liveUnitRigs.clear();
    falls.draw(now);
    if (now === 110) assert.equal(instance.sprite.alpha, 1);
    if (now === 410) assert.ok(instance.sprite.alpha < 1);
  }
  assert.equal(commands.includes("quadraticCurveTo"), kind === KIND.WIND_ADEPT);
  assert.equal(commands.filter(x => x === "circle").length, kind === KIND.WIND_ADEPT ? 0 : kind === KIND.WAR_ADEPT ? 1 : 2);
  assert(!renderer._seen.liveUnitRigs.has(12));
}
console.log("Unit fall continuity, reveal cleanup and shared poses passed");
