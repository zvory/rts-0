import strict from "node:assert/strict";
import * as THREE from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { MODEL_CAMERA_ELEVATION } from "../../client/src/renderer/model_lighting.js";
import { cultivatorBuildings } from "../../client/src/renderer/cultivator_models.js";
import { cultivatorBuilding } from "../../client/src/renderer/cultivator_buildings.js";
import { uprightWorldPoint } from "../../client/src/renderer/upright_unit_sprite.js";
import { KIND } from "../../client/src/protocol.js";
import { Renderer } from "../../client/src/renderer/index.js";
import { installFakePixi } from "./pixi_fakes.mjs";

const restorePixi = installFakePixi();
try {
  const parent = {
    clientWidth: 640,
    clientHeight: 480,
    appendChild(view) { view.parentNode = this; },
    removeChild(view) { view.parentNode = null; },
  };
  let renderNow = 1600;
  const renderer = await Renderer.create(parent, { renderClock: { now: () => renderNow } });
  renderer._map = { tileSize: 32 };
  const portal = {
    id: 506,
    owner: 1,
    kind: KIND.PORTAL,
    x: 320,
    y: 160,
    hp: 165,
    maxHp: 165,
    state: "idle",
  };
  const ownerColors = new Map([[1, 0x4878c8]]);
  const state = { playerId: 1, players: [{ id: 1, color: "#4878c8" }] };

  const calls = [];
  renderer._kjExperiment = { renderBuilding: (_, entity, tint, time) => calls.push([entity.kind, tint, time]) };
  renderer._drawBuilding({ ...portal, prodProgress: 0.5 }, ownerColors, state);
  const overlay = renderer._pools.buildingOverlays.get(portal.id);
  const [, , barY, , height] = overlay.calls.find(([op]) => op === "drawRect");
  strict.ok(barY + height < portal.y - cultivatorBuilding(portal).roof);
  const hp = renderer._hpBarSlot(portal.id);
  renderer._hpBar(hp, portal);
  strict.ok(hp.y + 5 < barY, "health and production bars occupy separate rows");

  renderer.app.renderer.screen = { width: 640, height: 480 };
  renderer.world.scale.x = 1;
  renderer.world.x = renderer.world.y = 0;
  renderer._mapTiltDegrees = 40;
  renderer._drawBuilding({ ...portal, prodProgress: 0.5 }, ownerColors, state);
  const tilted = uprightWorldPoint(renderer, portal, { x: portal.x, y: barY });
  strict.equal(overlay.rtsStaticRedraw, false);
  strict.notEqual(overlay.y, 0);
  strict.equal(overlay.y + barY, tilted.y, "cached progress follows the upright gate");
  renderNow = 2600;
  renderer._drawBuilding(portal, ownerColors, state);
  strict.deepEqual(calls, [[KIND.PORTAL, 0x4878c8, 1.6], [KIND.PORTAL, 0x4878c8, 1.6], [KIND.PORTAL, 0x4878c8, 2.6]]);
  delete renderer._kjExperiment;
  renderer.destroy();
} finally {
  restorePixi();
}

for (const factionId of [undefined, "kriegsia"]) {
  strict.equal(cultivatorBuilding({ kind: KIND.RESOURCE_DEPOT, factionId }), null);
}
for (const kind of [KIND.PORTAL, KIND.SHOP, KIND.TECHNIQUE_LIBRARY, KIND.RESOURCE_DEPOT]) {
  const entity = { kind, factionId: "cultivators" };
  const { key, roof } = cultivatorBuilding(entity);
  strict.equal(key, kind === KIND.RESOURCE_DEPOT ? "nexus" : kind);
  const rig = cultivatorBuildings[key](THREE);
  let triangles = 0;
  let top = -Infinity;
  const streams = [];
  const meshes = [];
  rig.root.traverse(part => {
    if (!part.isMesh) return;
    meshes.push(part);
    const { index, attributes } = part.geometry;
    for (const attr of Object.values(attributes)) strict.ok(attr.array.every(Number.isFinite));
    triangles += (index?.count ?? attributes.position.count) / 3;
    if (part.material.transparent) streams.push(part);
    else {
      const { position } = attributes;
      for (let i = 0; i < position.count; i++) {
        top = Math.max(top, position.getY(i) * Math.cos(MODEL_CAMERA_ELEVATION)
          - position.getZ(i) * Math.sin(MODEL_CAMERA_ELEVATION));
      }
    }
  });
  strict.equal(roof, Math.ceil(top), key + " projected roof clearance");
  strict.ok(triangles > 0 && triangles <= 2000, key + " triangle budget");
  strict.ok(meshes.length <= 6);
  strict.equal(streams.length, kind === KIND.PORTAL ? 3 : 0);
  const assets = meshes.map(m => [m.geometry, m.material, m.material.map]);
  rig.update(0, 0xff0000, { ...entity, buildProgress: 0.4 });
  strict.ok(rig.root.scale.y > 0 && rig.root.scale.y < 1);
  strict.ok(streams.every(m => !m.visible));
  strict.ok(meshes.some(m => m.material.color.getHex() === 0xff0000));
  rig.update(1, 0x0072b2, entity);
  strict.equal(rig.root.scale.y, 1);
  strict.ok(meshes.some(m => m.material.color.getHex() === 0x0072b2));
  strict.ok(streams.every(m => m.visible));
  const before = streams.map(m => m.quaternion.clone());
  rig.update(2, 0x0072b2, entity);
  streams.forEach((m, i) => strict.ok(!before[i].equals(m.quaternion)));
  meshes.forEach((m, i) => {
    strict.equal(m.geometry, assets[i][0]);
    strict.equal(m.material, assets[i][1]);
    strict.equal(m.material.map, assets[i][2]);
  });
}
console.log("portal_renderer_contracts: ok");
