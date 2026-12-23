import { KIND } from "../../client/src/protocol.js";
import { Renderer } from "../../client/src/renderer/index.js";
import { assert } from "./assertions.mjs";
import { _drawAttackTargetPreview, _drawMortarTargets, _drawArtilleryTargets } from "../../client/src/renderer/feedback.js";
import { RecordingGraphics, installFakePixi } from "./pixi_fakes.mjs";

{
  const ground = new RecordingGraphics();
  const air = new RecordingGraphics();
  const renderer = { _groundFeedbackGfx: ground, _feedbackGfx: air, visualNow: () => 100 };
  const target = { x: 200, y: 200, createdAt: 0, durationMs: 1000 };
  _drawMortarTargets.call(renderer, { liveMortarTargets: () => [target] });
  assert(ground.calls.some(([op]) => op === "lineTo") && !air.calls.length,
    "mortar impact warnings only draw on the ground");
  ground.calls.length = 0;
  _drawAttackTargetPreview.call(renderer, { attackTargetPreview: { x: 80, y: 80 } });
  _drawArtilleryTargets.call(renderer, { liveArtilleryTargets: () => [target] });
  assert(ground.calls.some(([op]) => op === "lineTo") &&
    air.calls.some(([op, x, y]) => op === "drawCircle" && y < target.y),
    "artillery warnings stay beneath units while the shell descends above them");
  const shadow = ground.calls.findIndex(([op, x, y]) =>
    op === "drawCircle" && x === target.x && y === target.y);
  assert(shadow >= 0 && ground.calls[shadow + 1]?.[0] === "beginFill" &&
    ground.calls[shadow + 2]?.[0] !== "lineStyle",
    "the artillery shadow does not inherit the attack preview outline");
}

const restorePixi = installFakePixi();
try {
  const parent = {
    clientWidth: 640,
    clientHeight: 480,
    appendChild(view) {
      view.parentNode = this;
    },
    removeChild(view) {
      view.parentNode = null;
    },
  };
  const renderer = await Renderer.create(parent);
  renderer._map = { tileSize: 32 };
  const damagedReveal = {
    id: 503,
    owner: 2,
    kind: KIND.RIFLEMAN,
    x: 160,
    y: 160,
    hp: 30,
    maxHp: 45,
    aboveFogReveal: true,
    shotReveal: true,
  };
  const fullHealthReveal = { ...damagedReveal, id: 504, hp: 45 };
  const visualOnlyGhost = { ...damagedReveal, id: 505, aboveFogReveal: false };

  renderer._drawAboveFogHp(damagedReveal);
  renderer._drawAboveFogHp(fullHealthReveal);
  renderer._drawAboveFogHp(visualOnlyGhost);

  const hpBar = renderer._pools.aboveFogHpBars.get(damagedReveal.id);
  assert(hpBar?.rtsBackground && hpBar?.rtsFill, "damaged actionable reveals draw an HP bar");
  assert(
    Math.abs(hpBar.rtsFill.scaleX - damagedReveal.hp / damagedReveal.maxHp) < 0.001,
    "actionable reveal HP bars use authoritative health",
  );
  assert(
    !renderer._pools.aboveFogHpBars.has(fullHealthReveal.id),
    "full-health actionable reveals do not draw an HP bar",
  );
  assert(
    !renderer._pools.aboveFogHpBars.has(visualOnlyGhost.id),
    "event-only shot-reveal ghosts never draw an HP bar",
  );
  const groundIndex = renderer.world.children.indexOf(renderer.layers.groundFeedback);
  assert(renderer.layers.groundFeedback.children.includes(renderer._groundFeedbackGfx) &&
    renderer.world.children.indexOf(renderer.layers.terrain) < groundIndex &&
    renderer.world.children.indexOf(renderer.layers.resources) < groundIndex &&
    groundIndex < renderer.world.children.indexOf(renderer.layers.buildingShadows) &&
    groundIndex < renderer.world.children.indexOf(renderer.layers.buildings) &&
    groundIndex < renderer.world.children.indexOf(renderer.layers.fog) &&
    groundIndex < renderer.world.children.indexOf(renderer.layers.units),
    "ground markings sit above resources and beneath building shadows, buildings, troops and fog");
  const fogIndex = renderer.world.children.indexOf(renderer.layers.fog);
  const revealIndex = renderer.world.children.indexOf(renderer.layers.shotReveals);
  const hpIndex = renderer.world.children.indexOf(renderer.layers.aboveFogHpBars);
  const feedbackIndex = renderer.world.children.indexOf(renderer.layers.feedback);
  assert(
    fogIndex < revealIndex && revealIndex < hpIndex && hpIndex < feedbackIndex,
    "actionable reveal HP bars render above fog and revealed units but below airborne effects",
  );
} finally {
  restorePixi();
}

console.log("firing_reveal_renderer_contracts: ok");
