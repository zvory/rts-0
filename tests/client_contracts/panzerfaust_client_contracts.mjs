// tests/client_contracts/panzerfaust_client_contracts.mjs
// Client-side Panzerfaust visual/event contracts imported by ../client_contracts.mjs.

import { assert } from "./assertions.mjs";
import { GameState } from "../../client/src/state.js";
import { EVENT, KIND, STATE, WEAPON_KIND } from "../../client/src/protocol.js";
import {
  createLiveRigDefinitions,
  liveRigKeyForEntity,
} from "../../client/src/renderer/rigs/live_routing.js";

const start = {
  playerId: 1,
  spectator: false,
  players: [{ id: 1, teamId: 1 }, { id: 2, teamId: 2 }],
  map: { w: 20, h: 20, tileSize: 32, terrain: [], resources: [] },
};

{
  const state = new GameState(start);
  state.applySnapshot({
    tick: 10,
    steel: 0,
    oil: 0,
    supplyUsed: 0,
    supplyCap: 10,
    entities: [{
      id: 31,
      owner: 1,
      kind: KIND.PANZERFAUST,
      x: 300,
      y: 340,
      hp: 45,
      maxHp: 45,
      state: STATE.ATTACK,
      weaponFacing: 0,
      panzerfaustLoaded: false,
    }],
    events: [
      { e: EVENT.PANZERFAUST_LAUNCH, from: 31, fromX: 300, fromY: 340, toX: 352, toY: 340, delayTicks: 15 },
      { e: EVENT.PANZERFAUST_IMPACT, x: 352, y: 340 },
      { e: EVENT.PANZERFAUST_LAUNCH, from: 32, toX: 360, toY: 340, delayTicks: 15 },
    ],
  });

  assert(state.livePanzerfaustShots(performance.now()).length === 0, "Panzerfaust impact clears matching in-flight tracer");
  assert(state.livePanzerfaustImpacts(performance.now()).length === 1, "Panzerfaust impact event creates a live impact cue");
  assert(state.weaponRecoil(31, KIND.PANZERFAUST, performance.now()) > 0, "Panzerfaust launch starts loaded-weapon recoil");
  assert(state.visibleTiles.length === 0, "Panzerfaust visual events do not stamp or extend client fog visibility");

  state.addPanzerfaustShot({
    e: EVENT.PANZERFAUST_LAUNCH,
    from: 31,
    fromX: 300,
    fromY: 340,
    toX: 352,
    toY: 340,
    delayTicks: 15,
  }, performance.now());
  assert(state.livePanzerfaustShots(performance.now()).length === 1, "Panzerfaust launch event creates a live tracer when impact has not arrived");
}

{
  const state = new GameState(start);
  state.applySnapshot({
    tick: 20,
    steel: 0,
    oil: 0,
    supplyUsed: 1,
    supplyCap: 10,
    entities: [{ id: 41, owner: 1, kind: KIND.PANZERFAUST, x: 96, y: 96, hp: 30, maxHp: 45, state: STATE.IDLE, panzerfaustLoaded: true }],
    events: [],
  });
  state.setSelection([41]);
  state.setControlGroup(0, state.selection);
  state.applySnapshot({
    tick: 21,
    steel: 0,
    oil: 0,
    supplyUsed: 1,
    supplyCap: 10,
    entities: [{ id: 41, owner: 1, kind: KIND.PANZERFAUST, x: 96, y: 96, hp: 30, maxHp: 45, state: STATE.IDLE, panzerfaustLoaded: false }],
    events: [],
  });

  assert(state.selection.has(41), "firing preserves Panzerfaust selection");
  assert(state.selectedEntities()[0]?.kind === KIND.PANZERFAUST, "the attacker remains a Panzerfaust after firing");
  assert(state.selectedEntities()[0]?.panzerfaustLoaded === false, "spent Panzerfaust reports its launcher as unloaded");
  assert(state.controlGroups[0].join(",") === "41", "firing preserves local control groups");
  assert(state.controlGroupEntities(0)[0]?.kind === KIND.PANZERFAUST, "control-group recall resolves the same Panzerfaust in place");
}

{
  const definitions = createLiveRigDefinitions();
  const loadedEntity = {
    id: 51,
    owner: 1,
    kind: KIND.PANZERFAUST,
    x: 100,
    y: 100,
    hp: 45,
    maxHp: 45,
    state: STATE.IDLE,
    panzerfaustLoaded: true,
  };
  const spentEntity = { ...loadedEntity, panzerfaustLoaded: false };
  const loadedKey = liveRigKeyForEntity(loadedEntity);
  const spentKey = liveRigKeyForEntity(spentEntity);
  const loadedDefinition = definitions.get(loadedKey);
  const spentDefinition = definitions.get(spentKey);
  assert(loadedKey !== spentKey, "loaded and spent Panzerfausts route to different live rigs");
  assert(loadedDefinition.id === "rifleman.panzerfaust-loaded.raster", "loaded Panzerfaust uses raster-native metadata");
  assert(spentDefinition.id === "rifleman.raster", "spent Panzerfaust immediately returns to normal Rifleman raster art");
}

{
  const state = new GameState(start);
  state.experimentalGraphicsEnabled = true;
  const tank = { id: 42, kind: KIND.TANK, owner: 2, x: 200, y: 200, facing: Math.PI / 2, hp: 290 };
  const launch = { e: EVENT.PANZERFAUST_LAUNCH, from: 5, fromX: 80, fromY: 200, toX: 200, toY: 200 };
  state.applySnapshot({ tick: 1, entities: [tank], events: [launch] });
  assert(state.panzerfaustShots[0].contact.x === 181, "round heads to near side of rotated tank");
  state.applySnapshot({ tick: 16, entities: [{ ...tank, y: 208 }],
    events: [{ e: EVENT.PANZERFAUST_IMPACT, x: 200, y: 208 }] });
  const hit = state.panzerfaustImpacts[0];
  assert(hit.x === 181 && hit.y > 194 && Math.cos(hit.normal) < -0.99,
    "impact follows visible tank and ejects outward from the near side");
  assert(Math.abs(hit.backAngle - Math.atan2(-8, -120)) < 1e-6,
    "spike points back to the launch position, independent of plate orientation");
  assert(!state.panzerfaustShots.length, "moving hit consumes its projectile");
  state.applySnapshot({ tick: 17, entities: [], events: [{ e: EVENT.PANZERFAUST_IMPACT, x: 10, y: 20 }] });
  assert(state.panzerfaustImpacts.at(-1).normal == null, "impact alone reveals no direction");
}

{
  const state = new GameState(start);
  const tank = { id: 1, kind: KIND.TANK, owner: 1, x: 100, y: 200 };
  const car = { id: 2, kind: KIND.SCOUT_CAR, owner: 2, x: 300, y: 200, facing: Math.PI / 2 };
  const building = { id: 3, kind: KIND.BARRACKS, owner: 2, x: 100, y: 400 };
  const gun = { id: 4, kind: KIND.ANTI_TANK_GUN, owner: 1, x: 100, y: 300 };
  const infantry = { id: 5, kind: KIND.RIFLEMAN, owner: 2, x: 200, y: 100 };
  const shot = { e: EVENT.ATTACK, from: 1, to: 2, weaponKind: WEAPON_KIND.TANK_CANNON };
  state.applySnapshot({
    tick: 10, entities: [tank, car, building, gun, infantry],
    events: [
      shot, { e: EVENT.MISS, to: 2 }, shot,
      { ...shot, from: 4, to: 3, weaponKind: WEAPON_KIND.ANTI_TANK_GUN },
      { ...shot, to: 5 },
      { ...shot, weaponKind: WEAPON_KIND.TANK_COAX },
    ],
  });
  const hits = state.livePanzerfaustImpacts(performance.now());
  assert(hits.length === 2, "Only landed AP hits share the Panzerfaust cue");
  const [, tankFlash, gunFlash, , coax] = state.muzzleFlashes;
  assert(tankFlash.cannon.durationMs === 3000 / 30 && gunFlash.cannon.durationMs === 2000 / 30,
    "Cannon flights take one tick per 70 world pixels");
  assert(!coax.cannon, "Coax keeps its own tracer");
  for (const [index, flash] of [tankFlash, gunFlash].entries()) {
    const hit = hits[index];
    assert(hit.createdAt === flash.createdAt + flash.cannon.durationMs,
      "Armor sparks start when the tracer arrives");
    assert(hit.x === flash.cannon.toX && hit.y === flash.cannon.toY,
      "Tracer and impact share a contact point");
  }
  assert(hits[0].x < car.x && hits[0].normal === Math.PI && hits[0].backAngle === Math.PI,
    "Tank AP strikes the near side of the rotated scout car");
  assert(hits[1].y === building.y - 32 - 6 && hits[1].normal === -Math.PI / 2,
    "AT gun AP strikes the near building wall");
}
