import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { PLAYER_PALETTE } from "../../client/src/config.js";
import { WEAPON_KIND } from "../../client/src/protocol.js";
import { MODEL_FRAMES } from "../../client/src/minimap_model_frames.js";
import { minimapModelPose, minimapModelSheet } from "../../client/src/minimap_models.js";
import { MinimapUnitIcons } from "../../client/src/minimap_unit_icons.js";

test("all palette sheets exist and the frame rectangles fit without overlap", () => {
  for (const color of PLAYER_PALETTE) {
    const path = minimapModelSheet("tank", color.toUpperCase());
    const bytes = fs.readFileSync(new URL("../../client" + path, import.meta.url));
    assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
    assert.equal(bytes.readUIntLE(24, 3) + 1, 1024);
    assert.equal(bytes.readUIntLE(27, 3) + 1, 1024);
  }
  assert.equal(minimapModelSheet("tank", "#abcdef"), null);
  assert.equal(minimapModelSheet("golem", PLAYER_PALETTE[0]), null);
  const used = [];
  for (const [key, [x, y, w]] of Object.entries(MODEL_FRAMES)) {
    assert.ok(x >= 0 && y >= 0 && w > 0 && x + w <= 1024 && y + w <= 1024, key);
    for (const [a, b, s] of used) assert.ok(x + w <= a || a + s <= x || y + w <= b || b + s <= y, key);
    used.push([x, y, w]);
  }
});

test("Panzerfaust carries the tube until windup, fires, then switches to unloaded poses", () => {
  const unit = { id: 7, kind: "panzerfaust", state: "move", panzerfaustLoaded: true };
  const state = {
    weaponRecoilKind: () => WEAPON_KIND.RIFLEMAN_RIFLE,
    weaponRecoil: () => 1,
    weaponRecoilPhase: () => 0.6,
  };
  const check = (expected) => {
    const pose = minimapModelPose(unit, state, 12);
    assert.equal(pose, expected);
    assert.ok(MODEL_FRAMES["panzerfaust-" + pose]);
  };
  check("run");
  unit.state = "attack";
  check("shoot");
  unit.panzerfaustWindupProgress = 0.5;
  check("windup4");
  delete unit.panzerfaustWindupProgress;
  unit.panzerfaustLoaded = false;
  state.weaponRecoilKind = () => WEAPON_KIND.PANZERFAUST_LOADED_SHOT;
  check("launch3");
  state.weaponRecoil = () => 0;
  check("emptyshoot");
  unit.state = "move";
  check("emptyrun");
});

test("one sheet per team, independent mounts, flash mask, rank fallback and disposal", async () => {
  const color = PLAYER_PALETTE[0],
    rotations = [],
    translations = [],
    sources = [];
  let loads = 0,
    closed = 0,
    fallback = 0;
  const sheet = {
    width: 1024,
    height: 1024,
    close() {
      closed++;
    },
  };
  const icons = new MinimapUnitIcons({
    loadModelSheet: async () => {
      loads++;
      return sheet;
    },
    loadImage: async () => {
      fallback++;
      return { width: 10, height: 10 };
    },
    createCanvas: () => ({ getContext: () => ({ drawImage() {}, fillRect() {} }) }),
  });
  await icons.prepare(["tank", "scout_car", "bow_novice", "war_adept"].map((kind) => ({ kind, color })));
  assert.equal(loads, 1);
  assert.equal(fallback, 0);
  await icons.prepare([{ kind: "war_adept", color, daoMaster: true }]);
  assert.equal(fallback, 1);
  const ctx = {
    save() {},
    restore() {},
    scale() {},
    rotate(a) {
      rotations.push(a);
    },
    translate(x) {
      translations.push(x);
    },
    drawImage(img) {
      sources.push(img);
    },
  };
  for (const kind of ["tank", "scout_car"]) {
    icons.draw(ctx, { kind, facing: 1, weaponFacing: 3 }, color, { x: 0, y: 0 }, 488, kind === "scout_car");
  }
  assert.deepEqual(rotations, [1, 2, 1, 2]);
  assert.ok(translations[1] > 0 && translations[4] < 0);
  assert.equal(translations[1], -translations[2]);
  assert.equal(translations[4], -translations[5]);
  assert.equal(sources[0], sheet);
  assert.notEqual(sources[2], sheet);
  assert.equal(sources[2], sources[3]);
  icons.destroy();
  assert.equal(closed, 1);
  assert.equal(sources[2].width, 0);
});
