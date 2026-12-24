import assert from "node:assert/strict";
import fs from "node:fs";
import { PNG } from "pngjs";
import { KIND, STATE } from "../../client/src/protocol.js";
import { BOW_APPROVED_FRAME_STRIP, createLiveFrameStrips, liveFrameStripFor, liveFrameStripKeyForEntity, liveFrameStripTextureKey } from "../../client/src/renderer/rigs/frame_strip_routing.js";
import { selectFrameStripPage } from "../../client/src/renderer/rigs/frame_strip_page_selection.js";
import { BOW_NOVICE_PNG_FRAME_STRIP, WIND_PNG_FRAME_STRIP, MAGIC_PNG_FRAME_STRIP, WAR_PNG_FRAME_STRIP,
  WIND_MASTER_PNG_FRAME_STRIP, MAGIC_MASTER_PNG_FRAME_STRIP, WAR_MASTER_PNG_FRAME_STRIP } from "../../client/src/renderer/rigs/disciple_png_strips.js";
import { PRESENTATION_ENTITY_FIELDS } from "../../client/src/presentation/entity_snapshot.js";
import { WARRIOR_PNG_FRAME_STRIP } from "../../client/src/renderer/rigs/warrior_png_strip.js";
import { frameStripFrameIndex, frameStripVisualFacing, frameStripSpriteOffset } from "../../client/src/renderer/rigs/frame_strip_runtime.js";
import { liveUnitIconMarkupFor } from "../../client/src/renderer/rigs/unit_icon_sources.js";
import { MinimapUnitIcons } from "../../client/src/minimap_unit_icons.js";
import { createMinimapAnimation } from "../../client/src/renderer/rigs/minimap_animation.js";
import { circularBodyRadius, pointHitsBodyCircle } from "../../client/src/input/placement.js";
import { buildFormationLinePreview } from "../../client/src/input/formation_line.js";
import { selectionProxyForEntity } from "../../client/src/input/selection_projection.js";
import { selectionBudgetGridModel } from "../../client/src/hud_selection_panel.js";

import { entityAttackRangeTiles, DAO_WAR_RANGE_TILES, DAO_WAR_BODY_SCALE, entityBodyRadius } from "../../client/src/config.js";
assert.equal(entityAttackRangeTiles({ kind: KIND.WAR_ADEPT, dao: "war" }), DAO_WAR_RANGE_TILES);
assert.equal(DAO_WAR_RANGE_TILES, 1.75);
assert.equal(entityBodyRadius({ kind: KIND.WAR_ADEPT, dao: "war" }), Math.fround(26 * Math.fround(DAO_WAR_BODY_SCALE)));
assert.equal(entityBodyRadius({ kind: KIND.WARRIOR }), 17);
const bodySubject = { id: 75, kind: KIND.WAR_ADEPT, dao: "war", x: 100, y: 100 };
assert.equal(circularBodyRadius(bodySubject), Math.fround(26 * Math.fround(DAO_WAR_BODY_SCALE)));
assert.equal(pointHitsBodyCircle(bodySubject, 120, 100, 0), false);
assert.equal(pointHitsBodyCircle({ ...bodySubject, kind: KIND.WARRIOR, dao: undefined }, 120, 100, 0), false);
assert.equal(selectionProxyForEntity(bodySubject).footprint.radiusPx, Math.fround(26 * Math.fround(DAO_WAR_BODY_SCALE)));
const formationPoints = [{ x: 300, y: 300 }, { x: 400, y: 300 }];
const formationUnits = Array.from({ length: 3 }, (_, index) =>
  ({ ...bodySubject, id: index + 1, y: 100 + index * 40 }));
assert.ok(buildFormationLinePreview(formationPoints, formationUnits).slots.every(slot => slot.y === 300));
assert.ok(buildFormationLinePreview(formationPoints, formationUnits.map(unit =>
  ({ ...unit, kind: KIND.WARRIOR, dao: undefined }))).slots.every(slot => slot.y === 300));
const rustUpgrades = fs.readFileSync(new URL("../../server/crates/rules/src/balance/upgrades.rs", import.meta.url), "utf8");
for (const [name, value] of [["DAO_WAR_BODY_SCALE", DAO_WAR_BODY_SCALE], ["DAO_WAR_RANGE_TILES", DAO_WAR_RANGE_TILES]]) {
  assert.equal(Number(rustUpgrades.match(new RegExp(`pub const ${name}: f32 = ([0-9.]+);`))[1]), value);
}

assert.ok(Math.abs(WAR_PNG_FRAME_STRIP.worldScale - 0.56) < 1e-8);
assert.equal(entityAttackRangeTiles({ kind: KIND.WARRIOR }), 0.75);
const strips = createLiveFrameStrips();
const warPages = liveFrameStripFor(strips, KIND.WAR_ADEPT).directionalStrips;
const warRun = warPages[2];
const runPages = warPages.filter(page => page.directional?.runCycles);
const warReady = warPages.find(page => page.warAdeptReady16);
assert.equal(new Set(runPages.map(page => liveFrameStripTextureKey(KIND.WAR_ADEPT, page, 1))).size,
  runPages.length, "run pages must have independent texture keys");
for (const page of runPages) {
  for (const path of [page.image, page.teamPaint.baseImage, page.teamPaint.paintImage]) {
    assert.equal(new URL(path, import.meta.url).searchParams.get("v"), page.imageVersion,
      "all layers on a run page must use the same cache version");
  }
}
const warThrust = warPages[3];
const bootLandmarks = JSON.parse(fs.readFileSync(new URL(
  "../../client/assets/rigs/war-adept-black-steel-thrust-v1/references/rear-boot-landmarks.json", import.meta.url)));
for (const [cardinal, name] of ["north", "east", "south", "west"].entries()) {
  const frames = bootLandmarks[name].slice(1);
  const planted = frames.map((boot, phase) => boot.map((coordinate, axis) =>
    coordinate - warThrust.frameOrigins[phase * 4 + cardinal][axis]));
  for (const contact of planted) {
    assert.ok(contact.every((coordinate, axis) => Math.abs(coordinate - planted[0][axis]) < 1e-9),
      `${name} rear contact anchors all three thrust frames`);
  }
}
const warFamily = { directionalPages: warPages.map(strip => ({ strip })) };
for (let direction = 0; direction < 8; direction++) {
  const facing = -Math.PI / 2 + direction * Math.PI / 4;
  const entity = { id: 80, kind: KIND.WAR_ADEPT, state: STATE.IDLE, facing, weaponFacing: facing };
  const idle = selectFrameStripPage(warFamily, entity).strip;
  const ready = { ...entity, state: STATE.ATTACK, targetId: 81 };
  assert.equal(idle, warPages[0]);
  assert.equal(frameStripFrameIndex(idle, entity), direction * 2);
  assert.equal(selectFrameStripPage(warFamily, ready).strip, warReady);
  assert.equal(frameStripFrameIndex(warReady, ready), direction * 2);
  assert.equal(frameStripVisualFacing(warReady, ready), 0);
  const moving = { frameStripMoving: true };
  const running = selectFrameStripPage(warFamily, ready, moving).strip;
  const runningFrame = frameStripFrameIndex(running, ready, moving);
  assert.equal(frameStripVisualFacing(running, ready, moving, runningFrame), 0);
  const recovery = { recoilProgress: 1, recoilPhase: WAR_PNG_FRAME_STRIP.firingFrameHoldPhase, recoilWeaponKind: "warrior_sword" };
  assert.equal(selectFrameStripPage(warFamily, ready, recovery).strip, warReady);
  assert.equal(selectFrameStripPage(warFamily, ready, { ...recovery, frameStripMoving: true }).strip, running);
  assert.equal(selectFrameStripPage(warFamily, ready, {
    ...recovery, recoilPhase: 0.5, recoilWeaponKind: "disciple_orb",
  }).strip, warReady);
}
const thrustPages = warPages.filter(page => page.warAdeptThrust);
assert.deepEqual(thrustPages.flatMap(page => page.thrustBearings).sort((a, b) => a - b),
  Array.from({ length: 16 }, (_, bearing) => bearing));
for (let bearing = 0; bearing < 16; bearing++) {
  const weaponFacing = -Math.PI / 2 + bearing * Math.PI / 8;
  const entity = { id: 80, kind: KIND.WAR_ADEPT, state: STATE.ATTACK, targetId: 81,
    facing: weaponFacing + Math.PI, weaponFacing };
  const strike = thrustPages.find(page => page.thrustBearings.includes(bearing));
  const column = strike.thrustBearings.indexOf(bearing);
  for (const offset of [-.49, 0, .49]) {
    const aimed = { ...entity, weaponFacing: weaponFacing + offset * Math.PI / 8 };
    for (const [phaseIndex, phase] of [.1, .5, .9].entries()) {
      const context = { recoilProgress: 1, recoilPhase: phase * warThrust.firingFrameHoldPhase,
        recoilWeaponKind: "warrior_sword", frameStripMoving: true };
      assert.equal(selectFrameStripPage(warFamily, aimed, context).strip, strike);
      assert.equal(frameStripFrameIndex(strike, aimed, context), phaseIndex * 4 + column);
      assert.equal(frameStripVisualFacing(strike, aimed, context), 0);
    }
  }
  const part = `page:${warPages.indexOf(strike)}:frame:${column}`;
  const markup = liveUnitIconMarkupFor(KIND.WAR_ADEPT, { minimapPart: part });
  assert.ok(markup.includes(strike.teamPaint.baseImage));
  assert.ok(markup.includes(strike.teamPaint.paintImage));
}
// The movement strip has its own 16-heading table, independent of stationary and strike bearings.
const angularStep = Math.PI / 8;
const standardPageByHeading = { 0: 8, 2: 8, 4: 2, 6: 9, 8: 10, 10: 10, 12: 11, 14: 11 };
const runMinimap = createMinimapAnimation();
const readyMinimap = createMinimapAnimation();
const readyPageIndex = warPages.indexOf(warReady);

// The full-cell minimap image is drawn about its center. Recover the rendered
// authored pivot from the actual layer transform and the padded cell size.
function minimapPivot(layer, strip, frame) {
  const [x, y] = strip.frameOrigins[frame];
  const paddedSize = Math.max(strip.frameWidth, strip.frameHeight) * 1.05;
  return [
    layer.x + (x - strip.frameWidth / 2) * layer.scaleX / paddedSize,
    layer.y + (y - strip.frameHeight / 2) * layer.scaleY / paddedSize,
  ];
}

for (let direction = 0; direction < 16; direction++) {
  const facing = -Math.PI / 2 + direction * angularStep;
  const entity = { id: 0, kind: KIND.WAR_ADEPT, state: STATE.MOVE, facing, weaponFacing: facing + Math.PI };
  const pageIndex = direction % 2 ? 4 + Math.floor(direction / 4) : standardPageByHeading[direction];
  const page = warPages[pageIndex];
  const start = [2, 3, 4, 7, 10, 11, 14, 15].includes(direction) ? 8 : 0;
  const count = 8;
  const moving = { frameStripMoving: true };
  const idle = { ...entity, state: STATE.IDLE, x: 100, y: 100, weaponFacing: facing };
  const ready = { ...idle, state: direction % 2 ? STATE.IDLE : STATE.ATTACK,
    targetId: direction % 2 ? 81 : null, facing: facing + Math.PI };
  assert.equal(selectFrameStripPage(warFamily, ready).strip, warReady);
  const idlePage = selectFrameStripPage(warFamily, idle).strip;
  assert.equal(idlePage, warPages[0]);
  for (const offset of [-0.49, 0, 0.49]) {
    assert.equal(frameStripFrameIndex(warReady, { ...ready, weaponFacing: facing + angularStep * offset }), direction);
    assert.equal(frameStripFrameIndex(idlePage, { ...idle, weaponFacing: facing + angularStep * offset }), direction);
  }
  readyMinimap.beginFrame([idle], {}, 0);
  const [idleLayer] = readyMinimap.layers(idle);
  readyMinimap.beginFrame([ready], {}, 200);
  const [readyLayer] = readyMinimap.layers(ready);
  assert.equal(readyLayer.part, `page:${readyPageIndex}:frame:${direction}`);
  const readyMarkup = liveUnitIconMarkupFor(KIND.WAR_ADEPT, { minimapPart: readyLayer.part });
  assert.match(readyMarkup, /viewBox="-10 -10 420 420"/, "the ready page uses the full minimap cell");
  assert.ok(readyMarkup.includes(warReady.teamPaint.baseImage) && readyMarkup.includes(warReady.teamPaint.paintImage));
  const idlePivot = minimapPivot(idleLayer, warPages[0], frameStripFrameIndex(warPages[0], idle));
  const readyPivot = minimapPivot(readyLayer, warReady, direction);
  assert.ok(readyPivot.every((coordinate, axis) => Math.abs(coordinate - idlePivot[axis]) < 1e-9),
    `Switching to ready preserves the War Adept's minimap anchor at heading ${direction}`);
  assert.equal(selectFrameStripPage(warFamily, entity, moving).strip, page);
  assert.equal(selectFrameStripPage(warFamily, entity, { frameStripMoving: false }).strip, warPages[0]);
  for (let phase = 0; phase <= 8; phase++) {
    const context = { ...moving, now: (phase + 0.5) * 866.667 / 8 };
    assert.equal(frameStripFrameIndex(page, entity, context), start + phase % count);
  }
  for (const offset of [-.49, .49]) {
    const turned = { ...entity, facing: facing + angularStep * offset };
    assert.equal(selectFrameStripPage(warFamily, turned, moving).strip, page);
    assert.equal(frameStripFrameIndex(page, turned, moving), start);
  }
  const now = 600;
  const minimapEntity = { ...entity, id: direction };
  runMinimap.beginFrame([minimapEntity], {}, now);
  const frame = frameStripFrameIndex(page, minimapEntity, { ...moving, now });
  const [layer] = runMinimap.layers(minimapEntity);
  assert.equal(layer.part, `page:${pageIndex}:frame:${frame}`);
  assert.ok(runMinimap.parts(entity.kind).includes(layer.part));
  const markup = liveUnitIconMarkupFor(entity.kind, { minimapPart: layer.part });
  assert.ok(markup.includes(page.teamPaint.baseImage));
  assert.ok(markup.includes(page.teamPaint.paintImage));
}
runMinimap.destroy();
readyMinimap.destroy();
assert.equal(liveFrameStripFor(strips, liveFrameStripKeyForEntity({
  kind: KIND.WAR_ADEPT, daoMaster: true,
})), WAR_MASTER_PNG_FRAME_STRIP);

for (const dao of [undefined]) {
  const entity = { kind: ({ wind: KIND.WIND_ADEPT, war: KIND.WAR_ADEPT, magic: KIND.MAGIC_ADEPT })[dao] || KIND.WARRIOR, dao };
  assert.equal(liveFrameStripFor(strips, liveFrameStripKeyForEntity(entity)), WARRIOR_PNG_FRAME_STRIP);
  assert.match(liveUnitIconMarkupFor(entity.kind, { dao }), /warrior-runtime-strip/);
}
const minimap = createMinimapAnimation();
for (const [dao, strip, weaponKind] of [
  ["wind", WIND_PNG_FRAME_STRIP, "warrior_sword"],
  ["magic", MAGIC_PNG_FRAME_STRIP, "disciple_orb"],
  ["war", WAR_PNG_FRAME_STRIP, "warrior_sword"],
]) {
  const entity = { id: 90, kind: ({ wind: KIND.WIND_ADEPT, war: KIND.WAR_ADEPT, magic: KIND.MAGIC_ADEPT })[dao] || KIND.WARRIOR, dao, state: STATE.MOVE,
    x: 10, y: 10, facing: 0.3, weaponFacing: 1.2 };
  const family = liveFrameStripFor(strips, liveFrameStripKeyForEntity(entity));
  assert.equal(dao === "war" ? family.directionalStrips[1] : family, strip);
  const png = PNG.sync.read(fs.readFileSync(new URL(`../../${strip.source.runtimeStrip}`, import.meta.url)));
  assert.equal(png.width, strip.frameWidth * strip.frameCount);
  assert.equal(png.height, strip.frameHeight * (strip.sheetRows || (strip.attackTrail ? 2 : 1)));
  const context = { now: 600, frameStripMoving: true };
  const gait = frameStripFrameIndex(strip, entity, context);
  assert.ok(strip.movementFrames.includes(gait));
  assert.equal(frameStripVisualFacing(strip, entity, context, gait), entity.facing - Math.PI / 2);
  // Attack state alone never invents shots; a different weapon's recoil cannot
  // accidentally trigger an archer or caster sequence after evolution.
  assert.equal(frameStripFrameIndex(strip, { ...entity, state: STATE.ATTACK }, { now: 600 }), 0);
  assert.equal(frameStripFrameIndex(strip, entity, { ...context, recoilProgress: 1, recoilPhase: 0,
    recoilWeaponKind: "disciple_arrow" }), gait);
  for (const [index, phase] of [0, 0.25, 0.5, 0.75].entries()) {
    const shot = { ...context, recoilWeaponKind: weaponKind, recoilProgress: 0.9,
      recoilPhase: phase * (strip.firingFrameHoldPhase || 1) };
    const frame = frameStripFrameIndex(strip, entity, shot);
    assert.equal(frame, strip.firingFrames[Math.min(index, strip.firingFrames.length - 1)]);
    assert.equal(frameStripVisualFacing(strip, entity, shot, frame), entity.weaponFacing + strip.firingFacingOffset);
  }
  assert.equal(frameStripFrameIndex(strip, entity, { ...context, recoilProgress: 0,
    recoilPhase: 1, recoilWeaponKind: weaponKind }), gait);
  assert.equal(frameStripFrameIndex(strip, { ...entity, state: STATE.IDLE }, context), gait,
    "automatic pursuit walks even while the public order state is idle");
  assert.equal(frameStripFrameIndex(strip, { ...entity, state: STATE.IDLE },
    { ...context, frameStripMoving: false }), 0);
  assert.match(liveUnitIconMarkupFor(entity.kind, { dao }), new RegExp(dao === "wind" ? "wind-melee-b-runtime-strip" : dao === "war" ? "war-adept-relaxed-idle-v1" : "magic-runtime-strip"));
  const movementPart = dao === "war" ? "page:2:frame:8" : "frame:2";
  assert.match(liveUnitIconMarkupFor(entity.kind, { minimapPart: movementPart }),
    new RegExp(dao === "wind" ? "wind-melee-b-runtime-strip" : dao === "war" ? "war-adept-black-steel-run-v1" : "magic-runtime-strip"));
  minimap.beginFrame([entity], {}, 600);
  const prefix = dao === "war" ? "page:2:frame:" : "frame:";
  if (dao === "war") {
    const movementPage = warPages[5];
    const layer = minimap.layers(entity)[0];
    const frame = frameStripFrameIndex(movementPage, entity, context);
    assert.equal(layer.part, `page:5:frame:${frame}`);
    assert.match(liveUnitIconMarkupFor(entity.kind, { minimapPart: layer.part }), /intermediate-1-fixed/);
    const runReference = frameStripSpriteOffset(warRun, 0);
    const offset = frameStripSpriteOffset(movementPage, frame);
    const visibleSize = movementPage.frameWidth * 1.05;
    assert.ok(Math.abs(layer.x - (offset.x - runReference.x) / visibleSize) < 1e-12);
    assert.ok(Math.abs(layer.y - (offset.y - runReference.y) / movementPage.worldScale / visibleSize) < 1e-12);
  } else {
    assert.ok(minimap.layers(entity)[0].part.startsWith(prefix));
  }
  assert.ok(minimap.parts(entity.kind).includes(`${prefix}${(dao === "war" ? warRun : strip).frameCount - 1}`));
  assert.equal(selectionBudgetGridModel([entity]).blocks[0].dao, dao);
}
// Authored torso centers and shoulder edges must stay inside the same circle used
// by placement, formation spacing, and click selection, at every facing.
for (const [dao, strip, cx, cy, halfWidth, halfDepth] of [
  [undefined, WARRIOR_PNG_FRAME_STRIP, 58, 80, 48, 32],
  ["wind", WIND_PNG_FRAME_STRIP, 128, 140, 48, 40],
  ["magic", MAGIC_PNG_FRAME_STRIP, 128, 140, 64, 52],
  ["war", WAR_PNG_FRAME_STRIP, 128, 146, 32, 28],
]) {
  const subject = { ...bodySubject, kind: ({ wind: KIND.WIND_ADEPT, war: KIND.WAR_ADEPT, magic: KIND.MAGIC_ADEPT })[dao] || KIND.WARRIOR, dao };
  const offset = frameStripSpriteOffset(strip, 0);
  for (let facing = 0; facing < Math.PI * 2; facing += Math.PI / 4) {
    const angle = frameStripVisualFacing(strip, { ...subject, facing }, {}, 0);
    for (const [x, y] of [[cx, cy], [cx - halfWidth, cy], [cx + halfWidth, cy],
      [cx, cy - halfDepth], [cx, cy + halfDepth]]) {
      const lx = (x - strip.frameWidth / 2) * strip.worldScale + offset.x;
      const ly = (y - strip.frameHeight / 2) * strip.worldScale + offset.y;
      const wx = subject.x + lx * Math.cos(angle) - ly * Math.sin(angle);
      const wy = subject.y + lx * Math.sin(angle) + ly * Math.cos(angle);
      assert.ok(pointHitsBodyCircle(subject, wx, wy, 0), `${dao || "novice"} torso at ${facing}`);
      assert.ok(Math.hypot(wx - subject.x, wy - subject.y) <=
        selectionProxyForEntity(subject).footprint.radiusPx);
    }
  }
}
// The step is presentation-only, bounded, and returns exactly to the authoritative pivot.
const warEntity = { id: 91, kind: KIND.WAR_ADEPT, dao: "war", x: 100, y: 100, facing: Math.PI / 2 };
const unchanged = structuredClone(warEntity);
for (const [phase, expected] of [[0, 0], [0.2, -2.88], [0.5, 16], [0.7, 16], [1, 0]]) {
  const context = { recoilProgress: 1, recoilPhase: phase * WAR_PNG_FRAME_STRIP.firingFrameHoldPhase,
    recoilWeaponKind: "warrior_sword" };
  const frame = frameStripFrameIndex(WAR_PNG_FRAME_STRIP, warEntity, context);
  const offset = frameStripSpriteOffset(WAR_PNG_FRAME_STRIP, frame, context);
  assert.ok(Math.abs(offset.y - (WAR_PNG_FRAME_STRIP.originLateralPx + expected * DAO_WAR_BODY_SCALE)) < 1e-8);
}
assert.equal(frameStripSpriteOffset(WAR_PNG_FRAME_STRIP, 5).y, WAR_PNG_FRAME_STRIP.originLateralPx);
assert.equal(frameStripSpriteOffset(WAR_PNG_FRAME_STRIP, 0, { recoilProgress: 1, recoilPhase: 0.5 }).y, WAR_PNG_FRAME_STRIP.originLateralPx);
assert.deepEqual(warEntity, unchanged);
assert.ok(PRESENTATION_ENTITY_FIELDS.includes("daoMaster"), "rank survives the worker presentation handoff");
for (const [dao, master, adept] of [["wind", WIND_MASTER_PNG_FRAME_STRIP, WIND_PNG_FRAME_STRIP],
  ["war", WAR_MASTER_PNG_FRAME_STRIP, WAR_PNG_FRAME_STRIP],
  ["magic", MAGIC_MASTER_PNG_FRAME_STRIP, MAGIC_PNG_FRAME_STRIP]]) {
  const unit = { id: 123, kind: ({ wind: KIND.WIND_ADEPT, war: KIND.WAR_ADEPT, magic: KIND.MAGIC_ADEPT })[dao], dao, daoMaster: true, state: STATE.IDLE, x: 0, y: 0 };
  assert.equal(strips.get(liveFrameStripKeyForEntity(unit)), master);
  assert.equal(master.worldScale, adept.worldScale * 1.2);
  assert.equal(entityBodyRadius(unit), entityBodyRadius({ ...unit, daoMaster: false }) * 1.2);
  const png = PNG.sync.read(fs.readFileSync(new URL(`../../${master.source.runtimeStrip}`, import.meta.url)));
  assert.equal(png.width, 8 * master.frameWidth);
  assert.equal(png.height, master.frameHeight * (master.sheetRows || (master.attackTrail ? 2 : 1)));
  for (let frame = 0; frame < 8; frame++) {
    let opaque = 0;
    for (let y = 0; y < master.frameHeight; y++) for (let x = 0; x < master.frameWidth; x++) {
      const alpha = png.data[(y * png.width + frame * master.frameWidth + x) * 4 + 3];
      if (alpha) opaque++;
      if (x === 0 || x === master.frameWidth - 1 || y === 0 || y === master.frameHeight - 1) assert.equal(alpha, 0, `${dao} frame ${frame} fits its cell`);
    }
    assert.ok(opaque > 500, `${dao} frame ${frame} is not blank`);
  }
  assert.match(liveUnitIconMarkupFor(unit.kind, { dao, daoMaster: true }), new RegExp(`${dao}-master-runtime-strip`));
  assert.match(liveUnitIconMarkupFor(unit.kind, { minimapPart: `master:frame:2` }), new RegExp(`${dao}-master-runtime-strip`));
  minimap.beginFrame([unit], {}, 600);
  assert.match(minimap.layers(unit)[0].part, /^master:frame:/);
  assert.ok(minimap.parts(unit.kind).includes(`master:frame:7`));
  for (const prepare of [true, false]) {
    const color = "#0072b2", requested = [], sheets = [];
    const icons = new MinimapUnitIcons({
      animation: createMinimapAnimation(),
      loadImage: async (_kind, _color, { minimapPart }) => {
        requested.push(minimapPart);
        return { width: 24, height: 24 };
      },
      loadModelSheet: async path => {
        sheets.push(path);
        return { width: 1024, height: 1024 };
      },
      createCanvas: () => ({ getContext: () => ({ drawImage() {}, fillRect() {} }) }),
      yieldToHost: async () => {},
    });
    if (prepare) await icons.prepare([{ ...unit, color }]);
    else {
      icons.beginFrame([unit], {}, 600);
      icons.draw({}, unit, color, unit, 480);
      await Promise.all([...icons.entries.values()].map(entry => entry.promise));
    }
    assert.deepEqual(requested.sort(), Array.from({ length: 8 }, (_, i) => `master:frame:${i}`),
      `${dao} Master ${prepare ? "preparation" : "first sight"} loads only Master frames`);
    assert.deepEqual(sheets, []);
    await icons.prepare([{ ...unit, daoMaster: false, color }]);
    assert.deepEqual(sheets, ["/assets/minimap-models-0072b2.webp"]);
    assert.equal(requested.length, 8);
    // Custom colors use rigs for both ranks, even when the Master arrived first.
    const custom = "#123456";
    const adeptUnit = { ...unit, id: 124, daoMaster: false };
    icons.beginFrame([unit, adeptUnit], {}, 600);
    icons.draw({}, unit, custom, unit, 480);
    icons.draw({}, adeptUnit, custom, adeptUnit, 480);
    await Promise.all([...icons.entries.values()].map(entry => entry.promise));
    assert.deepEqual(requested.slice(8).sort(), minimap.parts(unit.kind).sort());
    icons.destroy();
  }
  assert.equal(selectionBudgetGridModel([unit]).blocks[0].label, `${dao[0].toUpperCase() + dao.slice(1)} Master`);
}
minimap.destroy();
console.log("disciple_dao_sprite_contracts: ok");

// The preserved archer art is a live first-class kind, including its shot-driven frames.
assert.equal(liveFrameStripFor(strips, KIND.BOW_NOVICE), BOW_APPROVED_FRAME_STRIP);
assert.equal(entityAttackRangeTiles({ kind: KIND.BOW_NOVICE }), 5);
assert.equal(entityBodyRadius({ kind: KIND.BOW_NOVICE }), 17);
assert.match(liveUnitIconMarkupFor(KIND.BOW_NOVICE), /bow-disciple-full16-candidate-v1.*page-0-fixed/);
const bowPng = PNG.sync.read(fs.readFileSync(new URL(`../../${BOW_NOVICE_PNG_FRAME_STRIP.source.runtimeStrip}`, import.meta.url)));
assert.equal(bowPng.width, 8 * 256);
assert.equal(bowPng.height, 256);
for (const [index, phase] of [0, 0.25, 0.5, 0.75].entries()) {
  assert.equal(frameStripFrameIndex(BOW_NOVICE_PNG_FRAME_STRIP, { kind: KIND.BOW_NOVICE }, {
    now: 600, recoilProgress: 0.9, recoilPhase: phase, recoilWeaponKind: "disciple_arrow",
  }), 4 + index);
}
