import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import { PNG } from "pngjs";
import { UNIT_OCCLUSION_FRAME_BOUNDS } from "../../client/src/renderer/rigs/unit_occlusion_frame_bounds.js";
import { createLiveFrameStrips } from "../../client/src/renderer/rigs/frame_strip_routing.js";
import { KIND } from "../../client/src/protocol.js";
import {
  observationPostAlphaOverlaps, observationPostOccluders,
  observationPostsOccludeUnit, presentedUnitCorners,
} from "../../client/src/renderer/observation_post_occlusion.js";
import { projectRendererWorldPoint } from "../../client/src/renderer/upright_unit_sprite.js";
import { _drawConcealmentTileUnitOutlines } from "../../client/src/renderer/tree_unit_occlusion.js";

for (const [image, entry] of Object.entries(UNIT_OCCLUSION_FRAME_BOUNDS)) {
  const source = fs.readFileSync(new URL("../../client" + image, import.meta.url));
  assert.equal(crypto.createHash("sha256").update(source).digest("hex"), entry.sourceSha256,
    `regenerate legacy frame occlusion bounds after changing ${image}`);
}

const pixels = PNG.sync.read(fs.readFileSync(new URL("../../client/assets/rigs/observation-post/atlas.png", import.meta.url)));
const roofIndex = (100 * 2048 + 500) * 4;
assert.equal(pixels.data[roofIndex + 3], 0, "the canvas is absent from fixed-color source alpha");
assert.ok(pixels.data[roofIndex + 1024 * 4 + 3] > 64);
assert.ok(observationPostAlphaOverlaps({ left: 500, top: 100, right: 502, bottom: 102 }),
  "team-painted canvas occludes even when fixed atlas alpha is empty");
assert.ok(observationPostAlphaOverlaps({ left: 450, top: 300, right: 452, bottom: 302 }),
  "thin steel members can trigger the same readability cue");
assert.equal(observationPostAlphaOverlaps({ left: 480, top: 300, right: 482, bottom: 302 }), false,
  "transparent lattice openings do not occlude like a full bounding rectangle");
assert.equal(observationPostAlphaOverlaps({ left: -300, top: -300, right: -100, bottom: -100 }), false);
assert.equal(observationPostAlphaOverlaps({ left: 500, top: NaN, right: 510, bottom: 120 }), false);

const point = (x, y) => ({ x, y });
const post = { id: 1, kind: KIND.OBSERVATION_POST, x: 100, y: 200 };
const entity = { id: 2, kind: KIND.RIFLEMAN, owner: 1, x: 100, y: 110 };
const container = (x, y) => ({ x, y, scale: point(1, 1), rotation: 0, visible: true });
const postInstance = {
  atlas: {}, container: container(post.x, post.y),
  parts: new Map([["sprite.base", {
    sprite: { frame: { w: 1024, h: 1024 } },
    display: { x: 0, y: 0, rotation: 0, anchor: point(0, 0),
      pivot: point(512, 470), scale: point(64 / 230, 64 / 230) },
  }]]),
};
const unitInstance = {
  strip: { frameWidth: 20, frameHeight: 40, uprightBillboard: true,
    poseGeometry: { frameBounds: [{ x: 2, y: 2, width: 16, height: 36 }] } },
  _frameIndex: 0, container: container(entity.x, entity.y),
  sprite: { x: 0, y: 0, rotation: 0, anchor: point(.5, 1), pivot: point(0, 0), scale: point(.5, .5) },
};
const renderer = {
  layers: { units: {} }, _map: { tileSize: 32, concealmentTiles: [] },
  world: { x: 0, y: 0, scale: point(1, 1) },
  _liveRigPools: { buildingRigs: new Map([[1, postInstance]]), liveUnitRigs: new Map([[2, unitInstance]]) },
};
postInstance.container.parent = renderer.layers.units;
let occluders = observationPostOccluders(renderer, [post, entity]);
assert.equal(occluders.length, 1);
assert.equal(observationPostsOccludeUnit(renderer, entity, occluders), true,
  "a current-frame rifleman behind the opaque tarp receives readability admission");
assert.equal(observationPostsOccludeUnit(renderer, { ...entity, kind: KIND.SCOUT_PLANE }, occluders), false,
  "a plane above the same tarp needs no tower outline even north of its anchor");
const ordinaryStrip = createLiveFrameStrips().get(KIND.RIFLEMAN);
const ordinaryBounds = UNIT_OCCLUSION_FRAME_BOUNDS[ordinaryStrip.image.split("?")[0]].bounds[0];
assert.ok(ordinaryBounds && ordinaryBounds.width < ordinaryStrip.frameWidth);
const ordinaryInstance = { ...unitInstance, strip: ordinaryStrip,
  sprite: { ...unitInstance.sprite, anchor: point(.5, .5) } };
assert.ok(presentedUnitCorners(renderer, ordinaryInstance),
  "ordinary graphics use measured current-frame alpha bounds despite lacking poseGeometry");
const frameCorners = presentedUnitCorners(renderer, unitInstance);
assert.deepEqual([frameCorners[0].x, frameCorners[0].y], [96, 91], "bounds use current frame alpha and sprite anchor, not texture padding");
assert.equal(observationPostsOccludeUnit(renderer, { ...entity, y: 220 }, occluders), false,
  "a unit in front of the ground anchor is never occluded by the post");
assert.equal(observationPostsOccludeUnit(renderer, { ...entity, visionOnly: true }, occluders), false,
  "authoritative reveal-only entities keep their existing separate pass");
postInstance.container.visible = false;
assert.equal(observationPostOccluders(renderer, [post]).length, 0);
postInstance.container.visible = true;
postInstance.container.parent = {};
assert.equal(observationPostOccluders(renderer, [post]).length, 0,
  "loading/fallback bodies below units cannot trigger a false outline");
postInstance.container.parent = renderer.layers.units;

// Prove the same source pixel is queried after overscanned perspective + upright prewarping.
for (const tilt of [0, 35]) {
  renderer._mapTiltDegrees = tilt;
  renderer.app = { renderer: { screen: { width: 1000, height: 700 } } };
  renderer.world = { x: 900, y: 300, scale: point(2.3, 2.3) };
  occluders = observationPostOccluders(renderer, [post]);
  const roofWorld = { x: post.x + (500 - 512) * 64 / 230,
    y: post.y + (100 - 470) * 64 / 230 };
  let roofScreen;
  if (tilt) {
    const anchor = projectRendererWorldPoint(renderer, post);
    roofScreen = { x: anchor.x + (roofWorld.x - post.x) * 2.3,
      y: anchor.y + (roofWorld.y - post.y) * 2.3 };
  } else roofScreen = projectRendererWorldPoint(renderer, roofWorld);
  const ground = projectRendererWorldPoint(renderer, entity);
  // Move the tiny authored frame onto that known opaque cloth pixel in presented space.
  unitInstance.sprite.scale = point(.01, .01);
  unitInstance.sprite.x = (roofScreen.x - ground.x) / 2.3;
  unitInstance.sprite.y = (roofScreen.y - ground.y) / 2.3;
  assert.equal(observationPostsOccludeUnit(renderer, entity, occluders), true,
    `${tilt} degree post projection matches the alpha source`);
  const back = projectRendererWorldPoint(renderer, projectRendererWorldPoint(renderer, entity), true);
  assert.ok(Math.abs(back.x - entity.x) < 1e-9 && Math.abs(back.y - entity.y) < 1e-9);
}

// The existing actual-unit silhouette renderer is reused without bypassing its admission gates.
renderer._mapTiltDegrees = 0;
renderer.world = { x: 0, y: 0, scale: point(1, 1) };
unitInstance.sprite.x = unitInstance.sprite.y = 0;
unitInstance.sprite.scale = point(.5, .5);
occluders = observationPostOccluders(renderer, [post]);
const calls = [];
renderer._drawUnit = (unit, _colors, _state, options) => calls.push([unit.id, options]);
renderer._attachForestUnitOutline = () => {};
const contexts = new Map([[2, { now: 1000 }]]);
assert.equal(_drawConcealmentTileUnitOutlines.call(renderer, [post, entity], {}, new Map(), { renderContexts: contexts }), 1);
assert.equal(_drawConcealmentTileUnitOutlines.call(renderer, [entity], {}, new Map(),
  { renderContexts: contexts, posts: [post] }), 1, "the renderer can supply admitted posts separately");
assert.equal(_drawConcealmentTileUnitOutlines.call(renderer, [entity], {}, new Map(),
  { renderContexts: contexts, posts: [] }), 0, "a retained tower rig alone cannot trigger an outline");
assert.deepEqual(calls.map(([id]) => id), [entity.id, entity.id]);
assert.equal(calls[0][1].omitShadow, true);
assert.equal(calls[0][1].omitEffects, true);
assert.equal(calls[0][1].liveRigUnit, "forestUnitOutlineRigs");
assert.equal(_drawConcealmentTileUnitOutlines.call(renderer, [post], {}, new Map(), { renderContexts: contexts }), 0,
  "an unseen enemy omitted by the filtered frame is never manufactured for outline rendering");
console.log("observation_post_occlusion_contracts: alpha, depth, source frames, tilt/upright, admission and outline reuse passed");
