// tests/client_contracts/weapon_feedback_contracts.mjs
// Weapon identity hints must affect visual feedback without making clients depend on them.

import { RecordingGraphics } from "./pixi_fakes.mjs";
import { VisualEffectBuffers } from "../../client/src/state_visual_effects.js";
import { _drawMuzzleFlashes } from "../../client/src/renderer/muzzle_feedback.js";
import { assert } from "./assertions.mjs";
import { GameState } from "../../client/src/state.js";
import { EVENT, KIND, SETUP, STATE, WEAPON_KIND } from "../../client/src/protocol.js";
import {
  sampleWeaponRecoilCycle,
  weaponRecoilDurationMs,
} from "../../client/src/weapon_recoil_cycle.js";
import { liveUnitIconRigPoseFor } from "../../client/src/renderer/rigs/unit_icon_sources.js";

const start = {
  playerId: 1,
  tick: 0,
  map: {
    width: 4,
    height: 4,
    tileSize: 32,
    terrain: new Array(16).fill(0),
    resources: [],
  },
  players: [
    { id: 1, name: "A", color: "#ff0000", startTileX: 1, startTileY: 1 },
    { id: 2, name: "B", color: "#00ff00", startTileX: 2, startTileY: 2 },
  ],
};

{
  assert(
    weaponRecoilDurationMs(KIND.TANK, WEAPON_KIND.TANK_CANNON) === 650,
    "tank turret recoil uses a 650 ms cannon cycle",
  );
  assert(
    weaponRecoilDurationMs(KIND.RIFLEMAN, WEAPON_KIND.ARTILLERY_GUN) === 980,
    "explicit weapon identity overrides the attacker's fallback recoil duration",
  );
  assert(
    weaponRecoilDurationMs(KIND.RIFLEMAN, "unknown_future_weapon") === 420,
    "unknown weapon identity falls back to the attacker's recoil duration",
  );
  assert(
    weaponRecoilDurationMs(KIND.TANK, WEAPON_KIND.TANK_COAX) === weaponRecoilDurationMs(KIND.SCOUT_CAR, WEAPON_KIND.SCOUT_CAR_MG),
    "tank machine gun reuses scout car recoil timing",
  );

  const initial = sampleWeaponRecoilCycle(KIND.TANK, 0, WEAPON_KIND.TANK_CANNON);
  const kickBoundary = sampleWeaponRecoilCycle(KIND.TANK, 650 * 0.18, WEAPON_KIND.TANK_CANNON);
  const complete = sampleWeaponRecoilCycle(KIND.TANK, 650, WEAPON_KIND.TANK_CANNON);
  assert(initial.active && initial.phase === 0 && initial.progress === 1,
    "recoil cycle begins at full authored displacement");
  assert(
    kickBoundary.active && Math.abs(kickBoundary.progress - 0.88) < 1e-12 && kickBoundary.phase === 0.18,
    "recoil cycle preserves the cosine-settlement boundary after the held kick",
  );
  assert(
    complete.active && complete.phase === 1 && Math.abs(complete.progress) < 1e-12,
    "recoil cycle settles to rest at its inclusive duration boundary",
  );
  assert(
    sampleWeaponRecoilCycle(KIND.TANK, 650.001, WEAPON_KIND.TANK_CANNON).active === false,
    "recoil cycle expires immediately after its authored duration",
  );

  const tankRecoilPose = liveUnitIconRigPoseFor(KIND.TANK, { recoilProgress: 1, recoilPhase: 0 });
  assert(
    Math.abs(tankRecoilPose.parts["part.hull"].transform.x + 7.65) < 0.0001 &&
      Math.abs(tankRecoilPose.parts["part.barrel"].transform.scaleX - 0.728915663) < 0.0001 &&
      Math.abs(tankRecoilPose.parts["part.tank.flashCone"].alpha - 1) < 0.0001 &&
      Math.abs(tankRecoilPose.parts["part.tank.flashCore"].geometryScale.x - 3.4) < 0.0001 &&
      Math.abs(tankRecoilPose.parts["part.tank.flashGlow"].geometryScale.x - 3) < 0.0001,
    "animated Tank icons sample the live rig's body kick, barrel contraction, and muzzle flash bindings",
  );
}

{
  const renderClock = { now: () => 500_000 };
  const state = new GameState(start, { renderClock });
  state.applySnapshot({
    tick: 1, steel: 0, oil: 0, supplyUsed: 0, supplyCap: 10,
    entities: [
      { id: 1, owner: 1, kind: KIND.TANK, x: 100, y: 100, hp: 180, maxHp: 180, state: STATE.ATTACK },
      { id: 2, owner: 2, kind: KIND.TANK, x: 160, y: 100, hp: 180, maxHp: 180, state: STATE.IDLE },
    ],
    events: [{ e: EVENT.ATTACK, from: 1, to: 2, weaponKind: WEAPON_KIND.TANK_CANNON }],
  });
  assert(state.liveMuzzleFlashes(500_050).length === 1, "snapshot visual events use the injected render-clock timestamp");
  assert(state.weaponRecoil(1, KIND.TANK, 500_050) > 0, "recoil phase samples deterministically from injected visual time");
  assert(state.currRecvTime !== 500_000, "snapshot interpolation keeps its independent real receive clock");
}

{
  const state = new GameState(start);
  state.applySnapshot({
    tick: 1,
    steel: 0,
    oil: 0,
    supplyUsed: 0,
    supplyCap: 10,
    entities: [],
    events: [{
      e: EVENT.ATTACK,
      from: 99,
      to: 99,
      weaponKind: WEAPON_KIND.ARTILLERY_GUN,
      reveal: {
        owner: 2,
        kind: KIND.ARTILLERY,
        x: 512,
        y: 544,
        facing: 0,
        weaponFacing: 0,
        setupState: SETUP.DEPLOYED,
      },
    }],
  });
  assert(state.entityById(99)?.shotReveal === true, "artillery weapon-hint reveal creates a fog shot reveal");
  assert(state.liveMuzzleFlashes(performance.now()).length === 0, "artillery weapon-hint self-reveal does not draw a tracer");
  assert(state.weaponRecoil(99, KIND.ARTILLERY, performance.now()) > 0, "artillery weapon-hint self-reveal recoils the gun");
}

{
  const state = new GameState(start);
  state.applySnapshot({
    tick: 2,
    steel: 0,
    oil: 0,
    supplyUsed: 0,
    supplyCap: 10,
    entities: [
      { id: 5, owner: 1, kind: KIND.TANK, x: 100, y: 100, hp: 180, maxHp: 180, state: STATE.ATTACK, weaponFacing: 0 },
      { id: 6, owner: 2, kind: KIND.TANK, x: 160, y: 100, hp: 180, maxHp: 180, state: STATE.IDLE },
    ],
    events: [{ e: EVENT.ATTACK, from: 5, to: 6, toPos: [160, 100], weaponKind: WEAPON_KIND.TANK_CANNON }],
  });
  assert(state.liveMuzzleFlashes(performance.now())[0]?.weaponKind === WEAPON_KIND.TANK_CANNON, "default weapon hint is retained on muzzle feedback");
  assert(state.weaponRecoil(5, KIND.TANK, performance.now()) > 0, "default weapon hint preserves tank recoil");
}

{
  const state = new GameState(start);
  state.applySnapshot({
    tick: 21,
    steel: 0,
    oil: 0,
    supplyUsed: 0,
    supplyCap: 10,
    entities: [
      { id: 15, owner: 1, kind: KIND.TANK, x: 100, y: 100, hp: 180, maxHp: 180, state: STATE.ATTACK, weaponFacing: 0 },
      { id: 16, owner: 2, kind: KIND.WORKER, x: 160, y: 100, hp: 40, maxHp: 40, state: STATE.IDLE },
    ],
    events: [{ e: EVENT.ATTACK, from: 15, to: 16, toPos: [160, 100], weaponKind: WEAPON_KIND.TANK_COAX }],
  });
  assert(state.liveMuzzleFlashes(performance.now())[0]?.weaponKind === WEAPON_KIND.TANK_COAX, "tank coax weapon hint is retained on muzzle feedback");
  assert(state.weaponRecoil(15, KIND.TANK, performance.now()) === 0, "tank coax attack events do not start Tank cannon recoil");
  assert(state.weaponRecoilPhase(15, KIND.TANK, performance.now()) === 0, "tank coax attack events do not start a cannon recoil phase");
  const now = performance.now();
  assert(state.weaponRecoil(15, KIND.TANK, now, WEAPON_KIND.TANK_COAX) > 0, "coax attack starts its independent recoil");
  assert(state.weaponRecoil(15, KIND.TANK, now + 100, WEAPON_KIND.TANK_COAX) === 0, "coax recoil settles after 90 ms");
  assert(!state.visualEffects.tankCoaxRecoilById.has(15), "expired coax recoil is removed");
}

{
  const state = new GameState(start);
  state.applySnapshot({
    tick: 22,
    steel: 0,
    oil: 0,
    supplyUsed: 0,
    supplyCap: 10,
    entities: [
      { id: 25, owner: 1, kind: KIND.TANK, x: 100, y: 100, hp: 180, maxHp: 180, state: STATE.ATTACK, weaponFacing: 0 },
      { id: 26, owner: 2, kind: KIND.TANK, x: 160, y: 100, hp: 180, maxHp: 180, state: STATE.IDLE },
    ],
    events: [
      { e: EVENT.ATTACK, from: 25, to: 26, toPos: [160, 100], weaponKind: WEAPON_KIND.TANK_CANNON },
      { e: EVENT.ATTACK, from: 25, to: 26, toPos: [160, 100], weaponKind: WEAPON_KIND.TANK_COAX },
    ],
  });
  const flashes = state.liveMuzzleFlashes(performance.now());
  assert(flashes.length === 2, "same-tick cannon and coax events both keep muzzle feedback");
  assert(flashes[0].weaponKind === WEAPON_KIND.TANK_CANNON, "same-tick cannon feedback stays first");
  assert(flashes[1].weaponKind === WEAPON_KIND.TANK_COAX, "same-tick coax feedback stays second");
  assert(state.weaponRecoil(25, KIND.TANK, performance.now()) > 0, "same-tick cannon recoil is preserved when followed by coax feedback");
  assert(state.weaponRecoil(25, KIND.TANK, performance.now(), WEAPON_KIND.TANK_COAX) > 0, "same-tick coax recoil survives cannon recoil");
  assert(state.weaponRecoilKind(25) === WEAPON_KIND.TANK_CANNON, "recoil preserves the weapon that owns the authored animation");
}

{
  const state = new GameState(start);
  const now = performance.now();
  state.weaponRecoilById.set(91, now - 500);
  assert(
    state.weaponRecoil(91, KIND.RIFLEMAN, now, WEAPON_KIND.ARTILLERY_GUN) > 0,
    "explicit weapon hint can extend recoil timing through the GameState facade",
  );
  const hintedPhase = state.weaponRecoilPhase(91, KIND.RIFLEMAN, now, WEAPON_KIND.ARTILLERY_GUN);
  assert(
    hintedPhase > 0.5 && hintedPhase < 0.52,
    "explicit weapon hint also drives the linear recoil phase",
  );
  state.weaponRecoilById.set(92, now - 421);
  assert(state.weaponRecoilPhase(92, KIND.RIFLEMAN, now) === 0, "expired recoil phase returns zero");
  assert(!state.weaponRecoilById.has(92), "expired recoil phase prunes stale recoil records");
}

{
  const state = new GameState(start);
  state.applySnapshot({
    tick: 3,
    steel: 0,
    oil: 0,
    supplyUsed: 0,
    supplyCap: 10,
    entities: [
      { id: 7, owner: 1, kind: KIND.RIFLEMAN, x: 100, y: 120, hp: 40, maxHp: 40, state: STATE.ATTACK },
      { id: 8, owner: 2, kind: KIND.WORKER, x: 140, y: 120, hp: 40, maxHp: 40, state: STATE.IDLE },
    ],
    events: [{ e: EVENT.ATTACK, from: 7, to: 8, toPos: [140, 120], weaponKind: "unknown_future_weapon" }],
  });
  assert(state.liveMuzzleFlashes(performance.now()).length === 1, "unknown weapon hint still creates normal muzzle feedback");
  assert(state.weaponRecoil(7, KIND.RIFLEMAN, performance.now()) > 0, "unknown weapon hint preserves attacker-kind recoil fallback");
}

{
  const gun = { id: 1, kind: KIND.MACHINE_GUNNER, x: 0, y: 50 };
  const tank = { id: 2, kind: KIND.TANK, x: 160, y: 50 };
  const shot = { e: EVENT.ATTACK, from: 1, to: 2, weaponKind: WEAPON_KIND.MACHINE_GUNNER_MG,
    shotOrigin: [0, 50], toPos: [135, 50] };
  function contact(target, events = [shot]) {
    const effects = new VisualEffectBuffers();
    effects.applySnapshotEvents(events, 0, id => id === 1 ? gun : target);
    return effects.muzzleFlashes[0].bulletContact;
  }
  const front = contact(tank);
  assert(front.x === 127.5 && front.y === 44, "tank hit moves to the visible end plate");
  const side = contact({ ...tank, facing: Math.PI / 2 }, [{ ...shot, toPos: [146, 50] }]);
  assert(side.x === 141 && side.y === 44, "rotated tank presents its side armor");
  const scatter = contact(tank, [{ ...shot, toPos: [135, 59] }]);
  assert(scatter.x === 127.5 && scatter.y === 52.5, "off-center impacts preserve ray spread");
  assert(!contact(tank, [shot, { e: EVENT.MISS, to: 2 }]) && !contact({ ...tank, shotReveal: true })
    && !contact(tank, [{ ...shot, to: 0 }]), "only confirmed visible hits adjust the endpoint");
  function draw(age, target = tank, events = [shot]) {
    const effects = new VisualEffectBuffers();
    const entityById = id => id === 1 ? gun : target;
    effects.applySnapshotEvents(events, 0, entityById);
    const g = new RecordingGraphics();
    _drawMuzzleFlashes.call({ visualNow: () => age, _feedbackGfx: g }, {
      entityById, liveMuzzleFlashes: now => effects.liveMuzzleFlashes(now),
    });
    return g.calls;
  }
  const flight = draw(30);
  const tracer = flight.findIndex(([op, , color]) => op === "lineStyle" && color === 0xffd84a);
  assert(tracer >= 2 && flight[tracer][1] === 1.1
    && Math.abs(Math.hypot(flight[tracer - 1][1] - flight[tracer - 2][1],
      flight[tracer - 1][2] - flight[tracer - 2][2]) - 7.5) < 1e-6,
    "the larger impact sparks preserve the original bullet width and length");
  function sparks(...args) {
    return draw(...args).filter(([op, x]) => op === "lineTo" && Math.abs(x - front.x) < 9).length;
  }
  assert(sparks(30) === 0 && sparks(65) === 3 && sparks(150) === 0,
    "vehicle sparks appear at the ray endpoint only briefly after arrival");
  assert(!sparks(65, { ...tank, kind: KIND.RIFLEMAN }) && !sparks(65, null)
    && !sparks(65, { ...tank, shotReveal: true }), "infantry and concealed targets have no sparks");
  assert(!sparks(65, tank, [shot, { e: EVENT.MISS, to: 2 }]), "misses have no sparks");
}
