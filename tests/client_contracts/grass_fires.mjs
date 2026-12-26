import assert from "node:assert/strict";
import { KIND, TERRAIN } from "../../client/src/protocol.js";
import { GrassFires } from "../../client/src/renderer/grass_fires.js";
import { RecordingGraphics } from "./pixi_fakes.mjs";

function scene() {
  const map = { width: 16, height: 16, tileSize: 32, terrain: Array(256).fill(TERRAIN.GRASS) };
  const ash = new Set();
  class Graphics extends RecordingGraphics {
    destroy() { ash.delete(this); }
  }
  const fires = new GrassFires({ Graphics }, { addChildAt(g) { ash.add(g); return g; } });
  function frame(now, { shells = [], decals = [], fog, bounds } = {}) {
    const g = new Graphics();
    fires.update(map, shells, decals, now, fog, bounds, g);
    return g.calls.filter(call => call[1] === 0xff5905).length;
  }
  return { map, fires, frame, ash };
}

const rocket = id => ({ rocket: true, flightId: id, from: 7, createdAt: id * 200,
  facing: 0, shooterX: 200, shooterY: 200 });
const car = { x: 154, y: 200, deathEntityId: 5, kind: KIND.SCOUT_CAR, decalClass: "scorch" };
const tank = { ...car, x: 250, deathEntityId: 6, kind: KIND.TANK };
const hidden = { isVisible: () => false };
const away = { left: 350, top: 350, right: 450, bottom: 450 };

{
  const { frame, ash, fires } = scene();
  let previous = 0;
  for (let id = 1; id <= 18; id++) {
    const shells = [rocket(id), rocket(id)];
    frame(id * 200, { shells });
    assert.equal(ash.size, 1);
    const calls = [...ash][0].calls;
    const ink = calls.slice(calls.findLastIndex(c => c[0] === "clear"))
      .reduce((sum, c) => c[0] === "beginFill" ? sum + c[2] : sum, 0);
    assert(ink > previous, "the scorch grows with each distinct launch");
    previous = ink;
    const length = calls.length;
    assert.equal(frame(id * 200 + 180, { shells }), [4, 9, 15].filter(n => n <= id).length);
    assert.equal(calls.length, length, "unchanged soot is retained");
  }
  assert.equal(frame(5000, { fog: hidden }), 0);
  assert.equal(frame(6000, { bounds: away }), 0);
  assert.equal(ash.size, 0);
  assert.equal(frame(7000), 3);
  assert.equal(frame(21000), 0);
  const calls = [...ash][0].calls;
  assert.equal(calls.filter(c => c[0] === "beginFill").length, 150);
  const length = calls.length;
  for (let i = 0; i < 600; i++) frame(25000 + i * 10);
  assert.equal(calls.length, length, "cold patch generates no new fills");
  frame(35000, { shells: [rocket(19)] });
  assert.equal(frame(36000, { decals: [car] }), 0);
  fires.reset();
  assert.equal(ash.size, 0);
  frame(37000, { decals: [car, tank] });
  assert.equal(frame(38000), 3);
}

for (const [decal, count] of [[car, 1], [tank, 2], [{ ...tank, quietWreck: true }, 0],
  [{ ...car, deathEntityId: undefined }, 0], [{ ...car, kind: KIND.ANTI_TANK_GUN }, 0]]) {
  const { frame, map } = scene();
  frame(0, { decals: [decal] });
  assert.equal(frame(900, { decals: [decal] }), count);
  map.rainIntensity = .1;
  assert.equal(frame(1000), 0);
  map.rainIntensity = 0;
  assert.equal(frame(2000, { decals: [car, tank].filter(d => d.x === decal.x) }), 0);
}

for (const condition of ["rain", "storm", "water", "hidden", "history"]) {
  const { frame, map } = scene();
  if (condition === "water") map.terrain.fill(TERRAIN.WATER);
  if (condition === "history") frame(0, { decals: [{ ...car, deathEntityId: undefined }] });
  map.weather = condition;
  frame(200, { shells: Array.from({ length: 4 }, (_, i) => ({ ...rocket(i), createdAt: 200 })),
    fog: condition === "hidden" ? hidden : null });
  assert.equal(frame(1000), 0);
}
