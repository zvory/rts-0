import { infantrySpriteTuning } from "../../client/src/config.js";
import {infantryGroundAnchor} from '../../client/src/renderer/rigs/infantry_ground_alignment.js';
import { updateUprightBuildingSprite } from "../../client/src/renderer/upright_building_sprite.js";
import { RecordingGraphics } from "./pixi_fakes.mjs";
import { assertApprox } from "./assertions.mjs";
import { _drawMuzzleFlashes } from "../../client/src/renderer/muzzle_feedback.js";
import assert from "node:assert/strict";
import { applyMatchExperimentalGraphics } from "../../client/src/match_settings_toggles.js";
import { VisualEffectBackedState, VisualEffectBuffers } from "../../client/src/state_visual_effects.js";
import { EVENT } from "../../client/src/protocol.js";
import { prepareEntitySnapshots, preparedPresentationEntityRecord } from "../../client/src/presentation/entity_snapshot.js";
import { uprightBodyCorners, uprightWorldPoint, updateUprightUnitSprite } from "../../client/src/renderer/upright_unit_sprite.js";
import { tiltScreen } from "../../client/src/camera_tilt.js";
import fs from "node:fs";
import { PNG } from "pngjs";
import { readExperimentalGraphicsEnabled, writeExperimentalGraphicsEnabled } from "../../client/src/experimental_graphics_settings.js";
import { frameStripFrameIndex, frameStripVisualFacing, renderFrameStripUnit } from "../../client/src/renderer/rigs/frame_strip_runtime.js";
import { RIFLEMAN_EXPERIMENTAL_FRAME_STRIP as strip } from "../../client/src/renderer/rigs/rifleman_experimental_png_strip.js";
import { experimentalRiflemanMuzzle } from "../../client/src/renderer/rigs/rifleman_experimental_png_strip.js";
import { composeTeamPaintRgba } from "../../client/src/renderer/rigs/team_paint.js";
import { Renderer } from "../../client/src/renderer/index.js";
import { Camera } from "../../client/src/camera.js";
import { selectionProxyForEntity, projectSelectionProxy } from "../../client/src/input/selection_projection.js";
import { buildSettingsTabs } from "../../client/src/settings_panels.js";
import { memoryStorage, withFakeSettingsDocument, findFakeById } from "./fakes.mjs";
import { createInspectionPngPixiFactory, FakeContainer } from "../helpers/rig_inspection_pixi.mjs";

{
  const attacker = { id: 1, kind: "rifleman", x: 100, y: 200, facing: 0, weaponFacing: 0 };
  const state = {
    entityById: id => id === attacker.id ? attacker : null,
    liveMuzzleFlashes: () => [{ from: attacker.id, weaponKind: "rifleman_rifle", createdAt: 1000 }],
  };
  for (const experimental of [false, true]) {
    const graphics = new RecordingGraphics();
    _drawMuzzleFlashes.call({
      visualNow: () => 1000,
      _feedbackGfx: graphics,
      _experimentalRiflemanFrameStrip: () => experimental ? {} : null,
      _unitRenderContexts: new Map([[attacker.id, { visualScale: 0.5 }]]),
    }, state);
    const flashes = graphics.calls.filter(call => call[0] === "drawCircle");
    assert(flashes.length === (experimental ? 2 : 0),
      "experimental art needs rendered muzzle flashes; normal Rifleman art supplies its own");
    for (const flash of flashes) {
      assertApprox(flash[1], experimentalRiflemanMuzzle(attacker, 0.5).x, 0.001, "experimental flash follows the scaled muzzle x");
      assertApprox(flash[2], experimentalRiflemanMuzzle(attacker, 0.5).y, 0.001, "experimental flash follows the scaled muzzle height");
    }
  }
}

// An enabled preference does not imply a ready atlas. Fallback tracers must
// accompany the normal art's immediate shot, and expire on that same clock.
{
  const attacker = { id: 1, kind: "rifleman", x: 100, y: 200, facing: 0 };
  const effects = new VisualEffectBuffers();
  effects.applySnapshotEvents([
    { e: EVENT.ATTACK, from: 1, to: 2, weaponKind: "rifleman_rifle" },
  ], 1000, () => null, true);
  const state = {
    entityById: id => id === 1 ? attacker : { x: 200, y: 200 },
    liveMuzzleFlashes: now => effects.liveMuzzleFlashes(now),
  };
  for (const ready of [false, true]) for (const now of [1000, 1350]) {
    const graphics = new RecordingGraphics();
    _drawMuzzleFlashes.call({
      visualNow: () => now,
      _feedbackGfx: graphics,
      _experimentalRiflemanFrameStrip: () => ready ? {} : null,
    }, state);
    assert.equal(graphics.calls.length > 0, ready ? now === 1350 : now === 1000,
      "feedback timing follows ready experimental art or immediate normal fallback");
  }
  let ready = false, now = 1000;
  const graphics = new RecordingGraphics();
  const renderer = {
    visualNow: () => now,
    _feedbackGfx: graphics,
    _experimentalRiflemanFrameStrip: () => ready ? {} : null,
  };
  _drawMuzzleFlashes.call(renderer, state);
  assert.ok(graphics.calls.length > 0);
  graphics.calls.length = 0;
  ready = true; now = 1350;
  _drawMuzzleFlashes.call(renderer, state);
  assert.equal(graphics.calls.length, 0, "atlas readiness cannot replay a fallback shot");
  now = 1600;
  _drawMuzzleFlashes.call(renderer, state);
  assert.equal(renderer._experimentalShotTimes.size, 0, "expired shot timing is released");
}

const storage = memoryStorage();
storage.removeItem = key => storage.data.delete(key);
assert.equal(readExperimentalGraphicsEnabled(storage), true, "first startup enables the new graphics rollout");
assert.equal(storage.getItem("rts.experimentalGraphics.v2"), "1");
writeExperimentalGraphicsEnabled(true, storage);
assert.equal(readExperimentalGraphicsEnabled(storage), true);
writeExperimentalGraphicsEnabled(false, storage);
assert.equal(readExperimentalGraphicsEnabled(storage), false);
assert.equal(readExperimentalGraphicsEnabled({ getItem() { throw Error("unavailable"); } }), true);
assert.equal(readExperimentalGraphicsEnabled(null), true, "missing storage uses the enabled default");
assert.equal(readExperimentalGraphicsEnabled({ getItem() { return null; }, setItem() { throw Error("unavailable"); } }), true);
for (const previous of [null, "0", "1"]) {
  const migrated = memoryStorage();
  if (previous !== null) migrated.setItem("rts.experimentalGraphics.v1", previous);
  assert.equal(readExperimentalGraphicsEnabled(migrated), true, "each legacy preference receives the one-time flip");
  writeExperimentalGraphicsEnabled(false, migrated);
  assert.equal(migrated.getItem("rts.experimentalGraphics.v2"), "0");
  assert.equal(readExperimentalGraphicsEnabled(migrated), false, "opting out after rollout survives subsequent startups");
  assert.equal(readExperimentalGraphicsEnabled(migrated), false, "later reads never repeat the flip");
}
{
  const locationDescriptor = Object.getOwnPropertyDescriptor(globalThis, "location");
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const previewStorage = memoryStorage();
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: previewStorage });
    Object.defineProperty(globalThis, "location", { configurable: true, value: { search: "?rtsExperimentalGraphics=0" } });
    assert.equal(readExperimentalGraphicsEnabled(), false, "preview can explicitly disable the enabled default");
    assert.equal(previewStorage.getItem("rts.experimentalGraphics.v2"), null, "preview does not consume the rollout");
    writeExperimentalGraphicsEnabled(false);
    globalThis.location.search = "?rtsExperimentalGraphics=1";
    assert.equal(readExperimentalGraphicsEnabled(), true, "preview can opt in without overwriting a saved opt out");
    globalThis.location.search = "";
    assert.equal(readExperimentalGraphicsEnabled(), false, "leaving preview restores saved opt out");
  } finally {
    if (locationDescriptor) Object.defineProperty(globalThis, "location", locationDescriptor); else delete globalThis.location;
    if (storageDescriptor) Object.defineProperty(globalThis, "localStorage", storageDescriptor); else delete globalThis.localStorage;
  }
}
assert.doesNotThrow(() => writeExperimentalGraphicsEnabled(true, { setItem() { throw Error("unavailable"); } }));
withFakeSettingsDocument(() => {
  let enabled = false;
  const [tab] = buildSettingsTabs({ game: { experimentalGraphics: {
    state: () => ({ enabled }), onToggle: () => { enabled = !enabled; },
  } } }).filter(tab => tab.id === "game");
  const root = document.createElement("div"); tab.render(root, {});
  const checkbox = findFakeById(root, "experimental-graphics-toggle");
  assert.equal(checkbox.type, "button"); assert.equal(checkbox.getAttribute("role"), "switch");
  assert.equal(checkbox.getAttribute("aria-checked"), "false");
  checkbox.listeners.click(); assert.equal(enabled, true); assert.equal(checkbox.getAttribute("aria-checked"), "true");
});

// Disabled means no experimental image load; a late load cannot switch an opted-out match.
let loads = 0, available = null;
const rendererState = {
  _visualFrameStripTextureFor() { loads++; return available; },
  _experimentalRiflemanFrameStrip: Renderer.prototype._experimentalRiflemanFrameStrip,
  _experimentalTankFrameStrip: Renderer.prototype._experimentalTankFrameStrip,
};
assert.equal(rendererState._experimentalRiflemanFrameStrip(), null);
assert.equal(loads, 0);
Renderer.prototype.setExperimentalGraphicsEnabled.call(rendererState, true);
assert.equal(loads, 2); assert.equal(rendererState._experimentalRiflemanFrameStrip(), null);
Renderer.prototype.setExperimentalGraphicsEnabled.call(rendererState, false);
available = { source: {} };
assert.equal(rendererState._experimentalRiflemanFrameStrip(), null);
Renderer.prototype.setExperimentalGraphicsEnabled.call(rendererState, true);
assert.equal(rendererState._experimentalRiflemanFrameStrip().texture, available);
Renderer.prototype.setExperimentalGraphicsEnabled.call(rendererState, false);
assert.equal(rendererState._experimentalRiflemanFrameStrip(), null);

const entity = { id: 1, kind: "rifleman", state: "move", x: 100, y: 200, facing: 0, hp: 45, maxHp: 45 };
{
  const source = { ...entity, state: "attack", targetId: 2 };
  const prepared = prepareEntitySnapshots([source]).entries[0];
  const presented = preparedPresentationEntityRecord(prepared, source);
  assert.equal(presented.targetId, 2, "engagement survives the worker presentation handoff");
  const animationState = { strip };
  frameStripFrameIndex(strip, presented, { now: 0, recoilProgress: 1,
    recoilPhase: 0, recoilWeaponKind: "rifleman_rifle" }, animationState);
  assert.equal(frameStripFrameIndex(strip, presented, { now: 1700 }, animationState) % 16, 11,
    "an engaged unit retains its aimed hold between shots");
  assert.equal(frameStripFrameIndex(strip, { ...presented, targetId: null }, { now: 1700 }, animationState) % 16, 0,
    "a unit without a target returns to lowered idle after the combat hold");
}
// A formation must vary both its poses and its frame-change times, while each
// soldier keeps the original cadence and a reproducible phase after recreation.
{
  const poses = new Set(), changeTimes = new Set();
  for (let id = 1; id <= 60; id++) {
    const soldier = { ...entity, id, facing: Math.PI / 2 };
    const state = { strip };
    const frameAt = (now, target = soldier, animationState = state) =>
      frameStripFrameIndex(strip, target, { now, frameStripMoving: true }, animationState);
    const first = frameAt(0);
    poses.add(first);
    let firstChange = null;
    for (let now = 0; now < 540; now++) {
      const frame = frameAt(now);
      assert.ok(frame >= 2 && frame <= 7, "running stays within its six poses");
      assert.equal(frameAt(now + 540), frame, "each run loop still lasts 540 ms");
      assert.equal(frameAt(now + 90), 2 + (frame - 2 + 1) % 6, "each pose still lasts 90 ms");
      assert.equal(frameAt(now, soldier, { strip }), frame, "sprite recreation preserves the unit phase");
      assert.equal(frameAt(now, { ...soldier, facing: Math.PI }), frame + 4 * 16,
        "turning preserves the run phase");
      if (firstChange == null && frame !== first) firstChange = now;
    }
    changeTimes.add(firstChange);
    frameStripFrameIndex(strip, soldier, { now: 100, frameStripMoving: false }, state);
    assert.equal(frameAt(200), frameAt(200, soldier, { strip }), "stopping does not reset the phase");
  }
  assert.equal(poses.size, 6, "a formation occupies every run pose at the same time");
  assert.ok(changeTimes.size > 20, "frame changes are staggered within the 90 ms interval");
}
const renderHarness = { _liveRigPools: { units: new Map() }, _seen: { units: new Set() },
  layers: { units: new FakeContainer() }, _rigPixiFactory: createInspectionPngPixiFactory() };
for (let direction = 0; direction < 16; direction++) {
  const angle = Math.PI / 2 + direction * Math.PI / 8;
  for (const turns of [-2, 0, 2]) {
    entity.facing = angle + turns * Math.PI * 2;
    entity.weaponFacing = entity.facing + Math.PI;
    for (let phase = 0; phase < 6; phase++) {
      const frame = direction * 16 + 2 + phase;
      // Find this soldier's first pose rather than assuming a shared zero phase.
      const cycleStart = Array.from({ length: 540 }, (_, now) => now).find(now =>
        frameStripFrameIndex(strip, entity, { now, frameStripMoving: true }) % 16 === 2);
      const context = { now: cycleStart + phase * 90, frameStripMoving: true, teamColor: 0x0072b2 };
      assert.equal(frameStripFrameIndex(strip, entity, context), frame);
      assert.equal(frameStripVisualFacing(strip, entity, context), 0);
      const instance = renderFrameStripUnit(renderHarness, entity, strip, available, {
        poolName: "units", layerName: "units", renderContext: context,
      });
      assert.equal(instance.container.x, entity.x); assert.equal(instance.container.y, entity.y);
      assert.equal(instance.sprite.anchorY, 112 / 128);
      assert.equal(instance.sprite.texture.frame.x, frame % 16 * 128);
      assert.equal(instance.sprite.texture.frame.y, Math.floor(frame / 16) * 128);
    }
    entity.weaponFacing = angle;
    const animationState = { strip };
    // First shot articulates settle/ready/raise/shoulder/aim, then recoil/bolt/re-aim.
    for (const [now,pose] of [[0,8],[60,1],[100,9],[200,10],[300,11],[360,12],[500,13],[650,14],[800,11]]) {
      const context={now,frameStripMoving:false,recoilProgress:now<420?1:0,
        recoilPhase:now/420,recoilWeaponKind:"rifleman_rifle"};
      assert.equal(frameStripFrameIndex(strip, entity, context, animationState),direction*16+pose);
    }
    assert.equal(frameStripFrameIndex(strip, entity, {now:1530,frameStripMoving:false}, animationState),direction*16+15);
    assert.equal(frameStripFrameIndex(strip, entity, {now:1700,frameStripMoving:false}, animationState),direction*16);
    assert.equal(frameStripFrameIndex(strip, entity, {frameStripMoving:false}),direction*16);
  }
}
for (const instance of renderHarness._liveRigPools.units.values()) instance.destroy();
const oldProxy = selectionProxyForEntity(entity);
entity.weaponFacing = 0;
const eastMuzzle=strip.poseGeometry.muzzleByDirection[12];
assert.deepEqual(experimentalRiflemanMuzzle(entity, 0.5), { x: entity.x + eastMuzzle.x * .45 * .5, y: entity.y + eastMuzzle.y * .45 * .5 },
  "presentation muzzle offsets follow the body's scale");
const newProxy = selectionProxyForEntity(entity, 32, null, true);
assert.deepEqual(newProxy.footprint, oldProxy.footprint, "marquee and collision presentation stay grounded");
assert.equal(newProxy.directClickFootprint.kind, "polygon");
assert.ok(newProxy.directClickFootprint.points.some(point => point.y < newProxy.uprightAnchor.y - 35), "upright torso is clickable");
assert.equal(selectionProxyForEntity({ ...entity, visionOnly: true }, 32, null, true), null);

const read = name => PNG.sync.read(fs.readFileSync(new URL(`../../client/assets/rigs/rifleman-experimental-v3/${name}-atlas.png`, import.meta.url)));
const [neutral, base, paint] = ["neutral", "fixed", "paint"].map(read);
assert.equal(neutral.width, 2048); assert.equal(neutral.height, 2048);
assert.equal(base.width, neutral.width); assert.equal(paint.height, neutral.height);
const white = composeTeamPaintRgba(base.data, paint.data, 0xffffff);
const blue = composeTeamPaintRgba(base.data, paint.data, 0x0072b2);
const orange = composeTeamPaintRgba(base.data, paint.data, 0xd55e00);
const counts = Array.from({ length: 256 }, () => ({ visible: 0, colored: 0, fixed: 0 }));
for (let y = 0; y < neutral.height; y++) for (let x = 0; x < neutral.width; x++) {
  const i = (y * neutral.width + x) * 4, frame = Math.floor(y / 128) * 16 + Math.floor(x / 128);
  if (neutral.data[i + 3] < 20) continue;
  counts[frame].visible++;
  assert.ok(Math.abs(white[i + 3] - neutral.data[i + 3]) <= 1, "mask compositing preserves alpha coverage");
  for (let c = 0; c < 3; c++) assert.ok(Math.abs(white[i + c] - neutral.data[i + c]) <= 1,
    "white palette reconstructs approved source colors");
  assert.equal(blue[i + 3], orange[i + 3]);
  if (paint.data[i + 3] === 0) {
    counts[frame].fixed++;
    assert.deepEqual(blue.slice(i, i + 4), orange.slice(i, i + 4), "untinted materials ignore team color");
  } else if (Math.abs(blue[i] - orange[i]) > 20) counts[frame].colored++;
  const bounds=strip.poseGeometry.frameBounds[frame];
  if (y % 128 >= bounds.y+bounds.height-2) for (let c=0;c<3;c++) {
    assert.ok(Math.abs(blue[i+c]-orange[i+c])*blue[i+3]/255<=2, "boot sole color stays fixed within two composited PNG levels");
  }
}
for (const [frame, count] of counts.entries()) {
  assert.ok(count.visible > 300 && count.colored > 40 && count.fixed > 40, `complete fixed/paint split in frame ${frame}`);
}
console.log("experimental_graphics_contracts: one-time default-on persistence, live routing, 16-direction run/fire, hit areas and material masks passed");

// Presentation delay is scoped to opt-in Rifleman shots; other weapons and simulation
// event times retain their existing behavior with either setting.
for (const enabled of [false,true]) {
 const effects=new VisualEffectBuffers();
 effects.applySnapshotEvents([
  {e:EVENT.ATTACK,from:1,to:2,weaponKind:"rifleman_rifle"},
  {e:EVENT.ATTACK,from:3,to:2,weaponKind:"machine_gunner_mg"},
 ],1000,()=>null,enabled);
 assert.equal(effects.muzzleFlashes[0].createdAt,enabled?1350:1000);
 assert.equal(effects.muzzleFlashes[1].createdAt,1000);
 assert.equal(effects.weaponRecoilById.get(1).startedAt,1000);
}
{
 const state=new VisualEffectBackedState();state.entityById=()=>null;
 const match={state};applyMatchExperimentalGraphics(match,true);
 state.applySnapshotVisualEvents([{e:EVENT.ATTACK,from:1,to:2,weaponKind:"rifleman_rifle"}],1000);
 assert.equal(state.muzzleFlashes[0].createdAt,1350);
 applyMatchExperimentalGraphics(match,false);
 assert.equal(state.muzzleFlashes[0].createdAt,1000,"opting out restores pending shot timing immediately");
 state.applySnapshotVisualEvents([{e:EVENT.ATTACK,from:1,to:2,weaponKind:"rifleman_rifle"}],2000);
 assert.equal(state.muzzleFlashes[1].createdAt,2000);
}
await import("../../scripts/check-rifleman-sixteen.mjs");
{
  const angles = [], flags = [];
  const match = { state: {}, camera: { setMapTilt: a => angles.push(a) },
    renderer: { setExperimentalGraphicsEnabled: enabled => flags.push(enabled) } };
  applyMatchExperimentalGraphics(match, true);
  applyMatchExperimentalGraphics(match, false);
  assert.deepEqual(angles, [35, 0], "experimental graphics uses 55 degrees above ground (35 from vertical)");
  assert.deepEqual(flags, [true, false], "graphics preference still updates the worker");
  assert.equal(match.state.experimentalGraphicsEnabled, false);
  match.visualProfile = {mapTiltDegrees:35};
  applyMatchExperimentalGraphics(match,false);
  assert.equal(angles.at(-1),35,'an explicit Lab camera keeps 55-degree elevation with experimental graphics disabled');
}
for (const mapTilt of [35, 45]) for (const y of [100, 400, 700]) for (const x of [150, 600, 1050]) {
  const view = { viewW: 1200, viewH: 800, mapTilt }, anchor = { x, y };
  const offsets = [{ x: -40, y: -160 }, { x: 40, y: -160 },
    { x: 40, y: 0 }, { x: -40, y: 0 }];
  const foot = tiltScreen(view, anchor);
  const corners = uprightBodyCorners(view, anchor, offsets);
  corners.forEach((p, i) => {
    const presented = tiltScreen(view, p);
    assert.ok(Math.abs(presented.x - foot.x - offsets[i].x / foot.depth) < 1e-8);
    assert.ok(Math.abs(presented.y - foot.y - offsets[i].y / foot.depth) < 1e-8);
  });
}

// Body interactions and effect anchors follow the same upright pixels at every depth.
for (const mapTilt of [35, 45]) for (const y of [4700, 5000, 5300]) {
  const camera = new Camera(1200, 800, { mapTilt });
  camera.setBounds(10000, 10000, 1200, 800); camera.focusAt({ x: 5000, y: 5000 });
  const soldier = { id: 100, kind: "rifleman", owner: 1, x: 5150, y };
  const projection = camera.projectionSnapshot();
  const body = projectSelectionProxy(selectionProxyForEntity(soldier, 32, null, true), projection);
  const ground = infantryGroundAnchor(soldier);
  const foot = projection.project({ ...ground, heightPx: 0 });
  const headY = Math.min(...body.screenClickPolygon.map(p => p.y));
  const bodyHeight = 50.6 * infantrySpriteTuning(soldier.kind).size;
  assertApprox(headY, foot.y - bodyHeight * camera.zoom / foot.depth, 1e-7,
    "body click bounds include the Rifleman sprite scale");
  const renderer = { _mapTiltDegrees: mapTilt, app: { renderer: { screen: { width: 1200, height: 800 } } },
    world: { x: -camera.x * camera.zoom + 600, y: -camera.y * camera.zoom + 400,
      scale: { x: camera.zoom } } };
  for (const offset of [{ x: 24, y: -30 }, { x: 0, y: -48 }]) {
    const plane = uprightWorldPoint(renderer, ground, { x: ground.x + offset.x, y: ground.y + offset.y });
    const projected = projection.project({ ...plane, heightPx: 0 });
    assertApprox(projected.x, foot.x + offset.x * camera.zoom / foot.depth, 1e-7,
      "muzzle/HP x anchors align with upright body");
    assertApprox(projected.y, foot.y + offset.y * camera.zoom / foot.depth, 1e-7,
      "muzzle/HP y anchors align with upright body");
  }
}

// The v3 atlas opts into the upright mesh explicitly; changing its directory must
// not silently flatten the sprite back onto the tilted ground plane.
{
 const previousPixi=globalThis.PIXI;
 try {
  globalThis.PIXI={PerspectiveMesh:class{setCorners(...corners){this.corners=corners;}}};
  const renderer={_mapTiltDegrees:45,app:{renderer:{screen:{width:1200,height:800}}},
   world:{x:0,y:0,scale:{x:1}}};
  const instance={strip,silhouetteShadow:false,
   sprite:{anchor:{x:.5,y:112/128},scale:{x:.45,y:.45},x:0,y:0,texture:{},tint:0xffffff,visible:true},
   container:{x:600,y:400,scale:{x:1},addChild(){}}};
  assert.equal(strip.uprightBillboard,true);
  updateUprightUnitSprite(renderer,instance);
  assert.equal(instance.uprightMesh.visible,true);
  assert.equal(instance.sprite.visible,false);
  assert.ok(instance.uprightMesh.corners.every(Number.isFinite));
  renderer._mapTiltDegrees=0;instance.sprite.visible=true;
  updateUprightUnitSprite(renderer,instance);
  assert.equal(instance.uprightMesh.visible,false);
  assert.equal(instance.sprite.visible,true);
 }finally{if(previousPixi===undefined)delete globalThis.PIXI;else globalThis.PIXI=previousPixi;}
}

// Occupation changes presentation without replacing headings or animation, and
// a reused rig must expose its complete sprite again as soon as it leaves.
{
  const harness = { _liveRigPools: { units: new Map() }, _seen: { units: new Set() },
    layers: { units: new FakeContainer() }, _rigPixiFactory: createInspectionPngPixiFactory() };
  const subject = { id: 900, kind: "rifleman", x: 100, y: 200, state: "idle" };
  const render = (context) => renderFrameStripUnit(harness, subject, strip, available,
    { poolName: "units", layerName: "units", renderContext: { frameStripMoving: false, ...context } });
  let mask;
  for (let heading = 0; heading < 16; heading++) {
    subject.facing = subject.weaponFacing = Math.PI / 2 + heading * Math.PI / 8;
    const standing = render({});
    const top = standing.visualTopY;
    const occupied = render({ occupiedTrench: true });
    assert.equal(occupied, standing, "occupation reuses the rig");
    assert.equal(occupied._frameIndex, heading * 16 + 11, "all sixteen aimed headings remain reachable in the hole");
    assert.equal(occupied.sprite.y, 15, "approved shallow body offset");
    assertApprox(occupied.visualTopY, subject.y + (top - subject.y + 15) * .85, 1e-8,
      "health-bar top follows the lowered and scaled helmet");
    assert.ok(occupied.sprite.mask, "lower body is occluded");
    mask ??= occupied.sprite.mask;
    assert.equal(occupied.sprite.mask, mask, "reuse mask geometry across frames");
    const standingMuzzle = experimentalRiflemanMuzzle(subject, .85);
    assertApprox(experimentalRiflemanMuzzle(subject, .85, true).y - standingMuzzle.y, 15 * .85, 1e-8,
      "muzzle follows the lowered body");
    const exited = render({});
    assert.equal(exited.sprite.mask, null, "leaving removes lower-body clipping");
    assert.equal(mask.visible, false, "inactive mask cannot draw a white rectangle into the world");
    assert.equal(exited.sprite.y, 0, "leaving restores body height");
    assert.equal(exited.visualTopY, top);
  }
  const occupiedProxy = selectionProxyForEntity({ ...subject, occupiedTrenchId: 1 }, 32, null, true);
  const standingProxy = selectionProxyForEntity(subject, 32, null, true);
  assert.deepEqual(occupiedProxy.footprint, standingProxy.footprint, "occupation keeps ground marquee footprint");
  assert.ok(Math.min(...occupiedProxy.directClickFootprint.points.map(p => p.y)) >
    Math.min(...standingProxy.directClickFootprint.points.map(p => p.y)), "click bounds descend with the exposed body");
  const instance = render({ occupiedTrench: true });
  instance.destroy();
  assert.equal(mask.destroyed, true, "rig teardown releases its trench mask");
  assert.equal(instance.sprite.mask, null);
}

// Trench occupation holds aim even without a target or with stale movement state.
for (let heading = 0; heading < 16; heading++) {
  const subject = { id: 901, kind: "rifleman", x: 100, y: 200, state: "idle",
    facing: 0, weaponFacing: Math.PI / 2 + heading * Math.PI / 8, targetId: null };
  const instance = { strip };
  for (const [now, pose] of [[0,11], [100,11], [300,11], [360,12], [500,13], [650,14], [800,11], [1700,11], [3000,11]]) {
    const context = { now, occupiedTrench: true, frameStripMoving: true,
      recoilProgress: now < 420 ? 1 : 0, recoilPhase: now / 420, recoilWeaponKind: "rifleman_rifle" };
    assert.equal(frameStripFrameIndex(strip, subject, context, instance), heading * 16 + pose,
      "entrenched rifle stays level through windup, shot, bolt cycle and long idle");
  }
  assert.equal(frameStripFrameIndex(strip, subject, { now: 4000, occupiedTrench: false, frameStripMoving: false }, instance),
    heading * 16, "leaving a trench restores normal lowered idle");
}

// Building parts cancel the complete homography, including animated pivots/rotation.
{
 const previousPixi=globalThis.PIXI;
 try {
  globalThis.PIXI={PerspectiveMesh:class{setCorners(...corners){this.corners=corners;}}};
  for (const tilt of [35,45]) for (const rotation of [0,.35,-.4]) {
   const renderer={_mapTiltDegrees:tilt,app:{renderer:{screen:{width:1200,height:800}}},
    world:{x:-170,y:-90,scale:{x:1.7}}};
   const parent={children:[],addChildAt(child,index){this.children.splice(index,0,child);child.parent=this;}};
   const sprite={x:12,y:-7,rotation,scale:{x:.4,y:.3},pivot:{x:64,y:48},anchor:{x:0,y:0},
    texture:{orig:{width:128,height:128}},alpha:.45,tint:0x123456,visible:true,parent};
   const next={};parent.children=[sprite,next];
   const container={x:430,y:280,scale:{x:.85}};
   const record={display:sprite};
   updateUprightBuildingSprite(renderer,container,record,true);
   assert.deepEqual(parent.children,[sprite,record.uprightMesh,next],"mesh preserves per-part paint order");
   assert.equal(record.uprightMesh.alpha,.45);assert.equal(record.uprightMesh.tint,0x123456);
   const origin={x:container.x*1.7-170-600,y:container.y*1.7-90-400};
   const view={viewW:1200,viewH:800,mapTilt:tilt};
   const foot=tiltScreen(view,origin);
   [[0,0],[1,0],[1,1],[0,1]].forEach(([x,y],i)=>{
    const px=(x*128-64)*.4,py=(y*128-48)*.3;
    const dx=(12+px*Math.cos(rotation)-py*Math.sin(rotation))*.85*1.7;
    const dy=(-7+px*Math.sin(rotation)+py*Math.cos(rotation))*.85*1.7;
    const actual=tiltScreen(view,{x:origin.x+record.uprightMesh.corners[i*2]*.85*1.7,
     y:origin.y+record.uprightMesh.corners[i*2+1]*.85*1.7});
    assertApprox(actual.x,foot.x+dx/foot.depth,1e-7,"building part upright x");
    assertApprox(actual.y,foot.y+dy/foot.depth,1e-7,"building part upright y");
   });
   const mesh=record.uprightMesh;sprite.visible=true;
   updateUprightBuildingSprite(renderer,container,record,true);
   assert.equal(record.uprightMesh,mesh,"reuses GPU mesh across frames");
   sprite.visible=false;updateUprightBuildingSprite(renderer,container,record,true);
   assert.equal(mesh.visible,false,"hidden animation part cannot leave a stale mesh");
   sprite.visible=true;updateUprightBuildingSprite(renderer,container,record,false);
   assert.equal(sprite.visible,true);assert.equal(mesh.visible,false,"toggle restores native body");
  }
 }finally{if(previousPixi===undefined)delete globalThis.PIXI;else globalThis.PIXI=previousPixi;}
}
