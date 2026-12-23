import { assert } from "./assertions.mjs";
import { installFakePixi, RecordingGraphics } from "./pixi_fakes.mjs";
import { KIND, WEAPON_KIND } from "../../client/src/protocol.js";
import { CompactImpacts } from "../../client/src/renderer/compact_impacts.js";
import { _drawMuzzleFlashes } from "../../client/src/renderer/muzzle_feedback.js";

{
  const restore = installFakePixi();
  try {
    const pixi = globalThis.PIXI;
    const gun = { id: 1, kind: KIND.ANTI_TANK_GUN, x: 100, y: 100, weaponFacing: 0 };
    const shot = { from: 1, to: 2, targetPos: { x: 400, y: 100 },
      weaponKind: WEAPON_KIND.ANTI_TANK_GUN, createdAt: 0 };
    const renderer = {
      layers: { feedback: new pixi.Container() },
      _trackVisualAsset(id, promise) { this.ready = promise; },
    };
    const effects = renderer._compactImpacts = new CompactImpacts(pixi, renderer, async () => new pixi.Texture({}));
    await renderer.ready;
    function draw(age, shots = [shot]) {
      renderer.visualNow = () => age;
      renderer._feedbackGfx = new RecordingGraphics();
      _drawMuzzleFlashes.call(renderer, {
        liveMuzzleFlashes: () => shots,
        entityById: id => id === gun.id ? gun : null,
      });
      return renderer._feedbackGfx.calls;
    }
    const calls = draw(30);
    assert(calls.some(([op]) => op === "drawPolygon"), "AT gun emits a flare");
    assert(!calls.some(([op, x]) => op === "lineTo" && x > 200), "AT sparks remain near the muzzle");
    const [light] = effects.lights;
    const peak = light.alpha;
    assert(light.visible && light.blendMode === "screen" && peak > 0, "warm muzzle light appears");
    const close = draw(30, [{ ...shot, targetPos: { x: gun.x + 1, y: gun.y } }]);
    assert(close.some(([op, points]) => op === "drawPolygon" && points[2] > points[0]),
      "the flare points out of the barrel even when the target is inside its reach");
    draw(90);
    assert(effects.lights.length === 1 && light.alpha < peak, "light fades in its pooled slot");
    draw(165);
    assert(!light.visible, "light ends before the sparks");
    draw(30);
    draw(31, []);
    assert(!light.visible, "empty frame clears the muzzle light");
    const round = { ...shot, cannon: { x: 100, y: 100, toX: 400, toY: 100, durationMs: 200 } };
    const halfway = draw(100, [round]);
    assert(halfway.some(([op, x]) => op === "lineTo" && x > 240 && x < 300),
      "the shell crosses the gap without drawing a full-length beam");
    assert(draw(175, []).some(([op, x]) => op === "lineTo" && x > 350 && x < 400),
      "the tracer advances after the firing unit disappears");
    assert(!draw(200, []).some(([op]) => op === "lineTo"), "the streak ends at impact");
    effects.destroy();
    assert(light.destroyed, "teardown releases the muzzle light");
  } finally {
    restore();
  }
}
