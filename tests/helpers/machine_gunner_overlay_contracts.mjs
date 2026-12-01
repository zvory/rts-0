import {infantryGroundAnchor} from '../../client/src/renderer/rigs/infantry_ground_alignment.js';
import assert from "node:assert/strict";
import { KIND } from "../../client/src/protocol.js";
import { _ringRadius, _hpBar } from "../../client/src/renderer/entities.js";
import { uprightWorldPoint } from "../../client/src/renderer/upright_unit_sprite.js";
import { _drawMuzzleFlashes } from "../../client/src/renderer/muzzle_feedback.js";
import { rigContainerScale } from "../../client/src/renderer/rigs/animation.js";

export function assertMachineGunnerOverlayContracts() {

  const entity = { id: 1, kind: KIND.MACHINE_GUNNER, x: 100, y: 100, hp: 100, maxHp: 100 };
  const instance = { strip: { mgHumanAnimation: true }, visualTopY: 55 };
  const renderer = {
    _liveRigPools: { liveUnitRigs: new Map([[1, instance]]), liveShotRevealRigs: new Map([[1, instance]]) },
    _mapTiltDegrees: 25, app: { renderer: { screen: { width: 800, height: 600 } } },
    world: { scale: { x: 2 }, x: 0, y: 0 },
  };
  const graphic = () => ({
    clear() { return this; }, rect() { return this; }, fill() { return this; },
    position: {}, scale: { set() {} },
  });
  for (const reveal of [false, true]) {
    entity.shotReveal = reveal;
    assert.equal(_ringRadius.call(renderer, entity).cy, 0);
    const g = { rtsBackground: graphic(), rtsFill: graphic(), rtsTicks: graphic(),
      position: { set(x, y) { this.x = x; this.y = y; } } };
    _hpBar.call(renderer, g, entity);
    const expected = uprightWorldPoint(renderer, infantryGroundAnchor(entity), { x: entity.x, y: instance.visualTopY - 8 });
    assert.equal(g.position.x, expected.x);
    assert.equal(g.position.y, expected.y);
  }
  renderer._liveRigPools.liveUnitRigs.clear();
  renderer._liveRigPools.liveShotRevealRigs.clear();
  assert(_ringRadius.call(renderer, entity).cy > 0, "normal art keeps its original ring offset");

  instance.strip = { mgHumanAnimation: true,
    directional: { directionCount: 2, firstFacing: 0, firingStart: 0, firingFrames: 8 },
    poseGeometry: { muzzleByFrame: [{ x: 12, y: -20 }] } };
  instance._frameIndex = 0;
  for (const reveal of [false, true]) for (const occupiedTrench of [false, true]) {
    entity.shotReveal = reveal;
    const pool = reveal ? renderer._liveRigPools.liveShotRevealRigs : renderer._liveRigPools.liveUnitRigs;
    pool.set(entity.id, instance);
    const context = { occupiedTrench }, circles = [];
    renderer._unitRenderContexts = new Map([[entity.id, context]]);
    renderer.visualNow = () => 350;
    renderer._feedbackGfx = { circle(x, y) { circles.push({ x, y }); }, fill() {} };
    _drawMuzzleFlashes.call(renderer, {
      entityById: id => id === entity.id ? entity : null,
      liveMuzzleFlashes: () => [{ from: entity.id, createdAt: 350, weaponKind: 'machine_gunner_mg' }],
    });
    const scale = rigContainerScale(context);
    assert.deepEqual(circles[0], uprightWorldPoint(renderer, infantryGroundAnchor(entity,context),
      { x: entity.x + 12 * scale, y: infantryGroundAnchor(entity,context).y - 20 * scale }),
    "MG candidate flash follows the unsunk sprite even in a trench");
  }
}
