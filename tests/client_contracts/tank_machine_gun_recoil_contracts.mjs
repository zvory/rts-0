import assert from "node:assert/strict";
import { KIND, WEAPON_KIND } from "../../client/src/protocol.js";
import { createLiveRigDefinitions } from "../../client/src/renderer/rigs/live_routing.js";
import { createRigRenderContext, sampleRigAnimation, transformedRigAnchorPoint } from "../../client/src/renderer/rigs/animation.js";

import { compatibilitySnapshot, compatibilityState } from "../../client/src/renderer/worker_rehydration.js";

const fixedNow = 1000;
{
  const definition = createLiveRigDefinitions().get(KIND.TANK);
  for (const commanderFacing of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const entity = { id: 8, kind: KIND.TANK, owner: 1, x: 100, y: 100,
      facing: 0, weaponFacing: Math.PI / 4, commanderFacing };
    const idleContext = createRigRenderContext(entity, { now: fixedNow });
    const firingContext = createRigRenderContext(entity, { now: fixedNow,
      state: { weaponRecoil: (id, kind, now, weaponKind) => weaponKind === WEAPON_KIND.TANK_COAX ? 1 : 0 } });
    const idle = sampleRigAnimation(definition, entity, idleContext);
    const firing = sampleRigAnimation(definition, entity, firingContext);
    const scout = createRigRenderContext({ ...entity, kind: KIND.SCOUT_CAR, recoilProgress: 1 });
    const recoilPx = scout.recoilPx;
    for (const partId of ["part.hull", "part.turret", "part.barrel", "part.tank.flashCone"]) {
      assert.deepEqual(firing.parts[partId], idle.parts[partId], `${partId} is unaffected by machine gun fire`);
    }
    const muzzle = transformedRigAnchorPoint(definition, entity, "coaxMuzzle", idleContext);
    const firingMuzzle = transformedRigAnchorPoint(definition, entity, "coaxMuzzle", firingContext);
    assert.ok(Math.abs(firingMuzzle.x - muzzle.x + Math.cos(commanderFacing) * recoilPx) < 0.0001);
    assert.ok(Math.abs(firingMuzzle.y - muzzle.y + Math.sin(commanderFacing) * recoilPx) < 0.0001);
  }

}

// Worker rendering and host muzzle anchors must use the same independent clocks,
// including overlapping shots and a coax burst with no active cannon shot.
for (const cannonPhase of [0, 0.2, 0.9]) {
  const entity = { id: 8, kind: KIND.TANK, facing: 0, weaponFacing: 0, commanderFacing: 0 };
  const state = {
    weaponRecoil: (id, kind, now, weapon) => weapon === WEAPON_KIND.TANK_COAX ? 0.4 : 0,
    weaponRecoilPhase: (id, kind, now, weapon) => weapon === WEAPON_KIND.TANK_COAX ? 0.6 : cannonPhase,
  };
  const host = createRigRenderContext(entity, { now: fixedNow, state });
  const snapshot = compatibilitySnapshot({
    visualTimeMs: fixedNow, layers: { fogGatedWorld: [{ ...entity, type: "entity" }] },
  }, state);
  const worker = createRigRenderContext(entity, { now: fixedNow, state: compatibilityState(snapshot) });
  assert.equal(worker.commanderMountX, host.commanderMountX, "worker coax recovery matches host anchors");
  const independent = createRigRenderContext(entity, { now: fixedNow, state: {
    ...state, weaponRecoilPhase: (id, kind, now, weapon) => weapon === WEAPON_KIND.TANK_COAX ? 0.6 : 0,
  } });
  assert.equal(worker.commanderMountX, independent.commanderMountX, "cannon phase cannot alter coax recovery");
}
