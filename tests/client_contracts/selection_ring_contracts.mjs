// Selection-ring transform contracts imported by ../client_contracts.mjs.

import { assert, assertApprox } from "./assertions.mjs";
import { KIND } from "../../client/src/protocol.js";
import { _drawSelectionAndHp } from "../../client/src/renderer/entities.js";
import { RecordingGraphics } from "./pixi_fakes.mjs";

function drawSelectedRing(entity, renderer = {}) {
  const ringGfx = new RecordingGraphics();
  _drawSelectionAndHp.call(
    {
      _staticSlot() {
        ringGfx.rtsStaticRedraw = true;
        return ringGfx;
      },
      _ringRadius() {
        return { rx: 20, ry: 12, cy: 2 };
      },
      _hpBarSlot() {
        return {};
      },
      _hpBar() {},
      ...renderer,
    },
    entity,
    new Set([entity.id]),
    { playerId: 1 },
  );
  return ringGfx;
}

const facing = Math.PI / 3;
const tankRing = drawSelectedRing({
  id: 70, owner: 1, kind: KIND.TANK, x: 100, y: 100, facing,
});
const rifleman = {
  id: 71, owner: 1, kind: KIND.RIFLEMAN, x: 140, y: 100, facing,
};
const liveRigs = {
  _liveRigPools: {
    liveUnitRigs: new Map([[rifleman.id, { groundAnchor: { x: 140, y: 109 } }]]),
  },
  _seen: { liveUnitRigs: new Set([rifleman.id]) },
};
const riflemanRing = drawSelectedRing(rifleman, liveRigs);
assertApprox(riflemanRing.y, 109, 0.001, "infantry selection follows the current rendered ground anchor");
liveRigs._seen.liveUnitRigs.clear();
const fallbackRing = drawSelectedRing({ ...rifleman, x: 144, y: 102 }, liveRigs);
assertApprox(fallbackRing.x, 144, 0.001, "a retained rig does not pin a fallback ring to the previous x");
assertApprox(fallbackRing.y, 102, 0.001, "a retained rig does not pin a fallback ring to the previous y");

assert(tankRing.rotation === facing, "vehicle selection ovals rotate with body facing");
assert(riflemanRing.rotation === 0, "infantry selection ovals remain screen-aligned");
assertApprox(tankRing.x, 100, 0.001,
  "vehicle selection rotation keeps the ring horizontally centered on the entity");
assertApprox(tankRing.y, 102, 0.001,
  "vehicle selection rotation keeps the ground-projection offset screen-aligned");
const tankDashStarts = tankRing.calls.filter((call) => call[0] === "moveTo");
assert(tankDashStarts.length > 1, "the vehicle ring uses separate dashes");
for (const [, x, y] of tankDashStarts) {
  assertApprox((x / 20) ** 2 + (y / 12) ** 2, 1, 0.002,
    "vehicle selection dashes follow the ellipse around the ring's local center");
}
for (const ring of [tankRing, riflemanRing]) {
  for (const [i, call] of ring.calls.entries()) {
    if (call[0] !== "moveTo") continue;
    const [, x, y] = call;
    const [, midX, midY] = ring.calls[i + 1];
    const [, endX, endY] = ring.calls[i + 2];
    assertApprox(Math.hypot(midX - x, midY - y) + Math.hypot(endX - midX, endY - midY), 2.5, 0.025,
      "infantry and vehicle selection dashes have the same length");
  }
}
