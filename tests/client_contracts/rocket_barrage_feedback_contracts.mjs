import { assert, assertDeepEqual } from "./assertions.mjs";
import { _drawMortarImpacts, _drawMortarShells } from "../../client/src/renderer/feedback.js";
import { _drawPanzerfaustImpacts, drawPanzerfaustProjectile } from "../../client/src/renderer/panzerfaust_feedback.js";
import { RocketTruckVisuals } from "../../client/src/renderer/rocket_truck_visuals.js";
import { movementBodyClass } from "../../client/src/input/placement.js";
import { KIND } from "../../client/src/protocol.js";
import { CompactImpacts } from "../../client/src/renderer/compact_impacts.js";
import { installFakePixi, RecordingGraphics } from "./pixi_fakes.mjs";

assert(
  movementBodyClass(KIND.ROCKET_LAUNCHER) === "vehicleBody",
  "Rocket Trucks use oriented vehicle selection and placement geometry",
);

const priorNow = performance.now;
const fixedNow = 2000;
const rocket = {
  fromX: 100,
  fromY: 50,
  toX: 300,
  toY: 250,
  durationMs: 2000,
  createdAt: 1500,
  rocket: true,
};
const barrageGfx = new RecordingGraphics();
const panzerfaustGfx = new RecordingGraphics();
const pngGfx = new RecordingGraphics();
const sprite = { position: { set(x, y) { this.x = x; this.y = y; } } };
const visuals = Object.assign(Object.create(RocketTruckVisuals.prototype), {
  texture: {},
  racks: new Map(),
  projectiles: new Map(),
  projectileLayer: { addChild() {} },
  sprite: () => sprite,
});

performance.now = () => fixedNow;
try {
  _drawMortarShells.call({ _feedbackGfx: barrageGfx }, { liveMortarShells: () => [rocket] });
  drawPanzerfaustProjectile(panzerfaustGfx, rocket, fixedNow);
  visuals.update([], [rocket], new Map(), fixedNow, pngGfx);
} finally {
  performance.now = priorNow;
}
assertDeepEqual(
  barrageGfx.calls,
  [],
  "PNG rockets do not also draw the old rectangle projectile",
);
const facets = panzerfaustGfx.calls.filter(([op]) => op === "drawPolygon");
assert(facets.length > 20 && facets.every(([, points]) => points.every(Number.isFinite)),
  "Panzerfaust draws a projected mesh in flight");
const xs = facets.flatMap(([, points]) => points.filter((_, i) => i % 2 === 0));
assert(Math.min(...xs) < 150 && Math.max(...xs) > 150, "round straddles the sampled flight position");
assert(pngGfx.calls.length>0,'PNG rockets draw red exhaust');
assert(sprite.position.y<100,'PNG rocket flight rises above the straight path');
assert(Number.isFinite(sprite.rotation),'PNG rocket tracks the flight tangent');

const impact = { x: 320, y: 240, radiusTiles: 2, seed: 77, createdAt: 1700 };
const mortarGfx = new RecordingGraphics();
const rocketGfx = new RecordingGraphics();
performance.now = () => fixedNow;
try {
  _drawMortarImpacts.call(
    { _feedbackGfx: mortarGfx, _map: { tileSize: 32 } },
    { liveMortarImpacts: () => [impact] },
  );
  _drawMortarImpacts.call(
    { _feedbackGfx: rocketGfx, _map: { tileSize: 32 } },
    { liveMortarImpacts: () => [{ ...impact, rocket: true }] },
  );
} finally {
  performance.now = priorNow;
}
assertDeepEqual(
  rocketGfx.calls,
  mortarGfx.calls,
  "Rocket Truck impacts reuse the Mortar explosion visual exactly",
);

const restore = installFakePixi();
try {
  const pixi = globalThis.PIXI;
  const sheet = new pixi.Texture({});
  const renderer = {
    layers: { feedback: new pixi.Container() },
    _trackVisualAsset(id, promise) { this.ready = promise; },
    visualNow: () => impact.createdAt,
  };
  const visuals = renderer._compactImpacts = new CompactImpacts(pixi, renderer, async () => sheet);
  assert(!visuals.update([], fixedNow, 32), "vector fallback remains available during load");
  await renderer.ready;
  const hits = [impact, { ...impact, rocket: true }, { ...impact, radiusTiles: 1.4 }];
  _drawMortarImpacts.call(renderer, { liveMortarImpacts: () => hits });
  const [mortar, rocket, tank] = visuals.pool;
  assert(mortar.burst.texture === rocket.burst.texture, "equal seeds share impact frames");
  assert(mortar.burst.alpha === 0.5 && mortar.glow.alpha === 0.25, "compact burst and glow opacity");
  assert(Math.abs(tank.burst.scaleX / mortar.burst.scaleX - 0.7) < 1e-6, "tank HE follows its smaller radius");
  _drawPanzerfaustImpacts.call(renderer, { livePanzerfaustImpacts: () => [impact] });
  const [direct] = visuals.panzerfaustPool;
  assert(direct.burst.texture === mortar.burst.texture && direct.glow.visible,
    "Panzerfaust reuses the seeded burst and flash");
  assert(direct.burst.scaleX / mortar.burst.scaleX === 18 / 64 && direct.glow.scaleX < tank.glow.scaleX,
    "direct hit uses a smaller burst and glow independent of splash radius");
  visuals.updatePanzerfaust([{ ...impact, normal: Math.PI }], impact.createdAt);
  assert(direct.burst.texture === visuals.frame(100) && direct.burst.rotation === Math.PI,
    "hull hit uses the outward-facing fragment animation");
  visuals.updatePanzerfaust([impact], impact.createdAt);
  assert(direct.burst.rotation === 0 && direct.burst.alpha === 0.5,
    "reused burst resets for an impact with no visible launch");
  _drawPanzerfaustImpacts.call(renderer, { livePanzerfaustImpacts: () => [] });
  assert(!direct.glow.visible && !direct.burst.visible && tank.burst.visible,
    "clearing direct hits leaves concurrent HE sprites alone");
  const initial = mortar.burst.texture;
  visuals.update([impact], fixedNow, 32);
  assert(!mortar.glow.visible && mortar.burst.visible && mortar.burst.texture !== initial, "flash ends before fragments");
  assert(!rocket.glow.visible && !rocket.burst.visible, "expired salvo slots are hidden");
  visuals.update([], fixedNow, 32);
  assert(!mortar.burst.visible, "empty feedback clears all impacts");
  visuals.update([impact], impact.createdAt + 500, 32);
  assert(!mortar.burst.visible, "500 ms ends the effect");
  visuals.destroy();
  assert(sheet.destroyed && initial.destroyed && mortar.burst.destroyed && direct.burst.destroyed, "teardown releases views and sheet");
} finally {
  restore();
}

{
  const hit = { ...impact, normal: Math.PI, strike: { targetId: 4, angle: 0, facing: 0, dx: -20, dy: 0 } };
  function strikePolygons(age, target) {
    const gfx = new RecordingGraphics();
    _drawPanzerfaustImpacts.call({ _feedbackGfx: gfx, visualNow: () => hit.createdAt + age }, {
      livePanzerfaustImpacts: () => [hit], entityById: () => target,
    });
    return gfx.calls.filter(([op]) => op === "drawPolygon").map(([, points]) => points);
  }
  const pulse = strikePolygons(50, { x: 340, y: 246, facing: 0 }).at(-1);
  assert(pulse[4] > 332 && pulse[5] === 240, "pulse points into armor along incoming path");
  const scar = strikePolygons(700, { x: 410, y: 260, facing: Math.PI / 2 });
  assert(scar.length === 2 && scar[0].every((n,i) => Math.abs(n - (i % 2 ? 237 : 410)) < 7),
    "cooled mark stays on the moving, rotating plate");
  assert(!strikePolygons(700, null).length, "hidden vehicle leaves no floating mark");
}
