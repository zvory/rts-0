import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as T from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { GLTFLoader } from "../../client/assets/experiments/rifleman-live-3d/three/loaders/GLTFLoader.js";
import { mergeGeometries } from "../../client/assets/experiments/rifleman-live-3d/three/utils/BufferGeometryUtils.js";
import { ModelAtlas } from "../../client/src/renderer/model_atlas.js";
import { VehicleAtlas } from "../../client/src/renderer/vehicle_atlas.js";
import { equipPanzerfaust } from "../../client/src/renderer/panzerfaust_model.js";
import { mergeHuman } from "../../client/src/renderer/merge_infantry.js";
import { gunnerTurn, gunnerDeploymentAnchor, infantrySoleBase, prepareGunnerDeployment } from "../../client/src/renderer/gunner_deployment.js";
import { modelScale } from "../../client/src/renderer/lab_model_render.js";
import { VehicleTiles } from "../../client/src/renderer/vehicle_tiles.js";
import { MODEL_CAMERA_ELEVATION, VEHICLE_TILE_SPAN } from "../../client/src/renderer/model_lighting.js";
import { INFANTRY_MODEL_WORLD_PX_PER_METER } from "../../client/src/renderer/rigs/infantry_visual_scale.js";
import { drawInfantryPose, gunnerStances } from "../../client/src/renderer/infantry_fall.js";
import { fallPose } from "../../client/src/renderer/rifleman_fall.js";
import { bakeClips } from "../../client/src/renderer/infantry_clip.js";

import { addRig, rigProject } from "../../client/src/renderer/rig_shadows.js";
import { ModelShadowBatches } from "../../client/src/renderer/model_shadow_batches.js";

// Inspect the exact geometry and palette sent to the terrain context.
class Stub {
  constructor(opts) {Object.assign(this,opts);}
  addChild() {}
  destroy() { assert.ok(!this.disposed); this.disposed = true; }
  update() {}
  setDataWithSize(data, size) { this.data = data; this.size = size; }
}
function rigLayer() {
  const pixi = { Container:Stub, Mesh:Stub, Geometry:Stub, BufferImageSource:Stub, Buffer:Stub, BufferUsage:{} };
  const layer = {
    pixi,
    modelBatches:new ModelShadowBatches(pixi,new Stub()),
    _createUnitShader:()=>new Stub(),
    addRig(...args) { return addRig(layer,...args); },
  };
  return layer;
}
const gpu = {
  capabilities: { maxTextureSize: 8192 },
  getContext: () => ({ MAX_RENDERBUFFER_SIZE: 1, getParameter: key => key === 1 ? 8192 : [8192, 8192] }),
};
// A second push with the same stance must skip support projection, including
// track shoes, even when using the CPU terrain-caster fallback.
function checkOutlineReuse(atlas, model, kind) {
  const instance = { model };
  const capture = pose => {
    const parts = [];
    const layer = { addModelPart(geometry, matrix) {
      parts.push([geometry.attributes.position.count, ...matrix]);
    } };
    atlas.push(model, kind, instance, false, { layer }, pose);
    atlas.resetPage();
    return parts;
  };
  const parts = capture(0);
  const bounds = instance.modelBounds;
  assert.ok(parts.length && bounds.every(Number.isFinite));
  atlas.outline.add = () => assert.fail(kind + " resampled a cached shape");
  assert.deepEqual(capture(0), parts);
  assert.equal(instance.modelBounds, bounds);
  delete atlas.outline.add;
  capture(1);
  assert.notEqual(instance.modelBounds, bounds);
}

const camera = new T.OrthographicCamera(-65, 65, 65, -65, 0.01, 500);
camera.position.set(0, 140, 145);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld();

// Project the radial envelope of every visible vertex, so a sampled pose
// covers every possible facing. Include flashes, moving treads and tools.
for (const kind of ["tank", "scout_car", "command_car", "artillery", "mortar_team", "anti_tank_gun", "worker"]) {
  const { build } = await import("../../client/src/renderer/kj_" + kind + ".js");
  const model = build(T, kind, mergeGeometries);
  const stage = new T.Group().add(model.root);
  stage.scale.setScalar(modelScale[kind] * 320 / VEHICLE_TILE_SPAN);
  const instance = {};
  new VehicleTiles(4800).place(kind, instance);
  const {width, height, top} = instance.packedTile;
  const point = new T.Vector3(), world = new T.Matrix4();
  const wheelsState = {};
  let radius = 0, above = 0, below = 0;
  const sin = Math.sin(MODEL_CAMERA_ELEVATION), cos = Math.cos(MODEL_CAMERA_ELEVATION);
  // Include peak tank pitch, gun rollback and the fully settled pose.
  const ages = [0, .02, .04, .06, .08, .18, .30, .39, Infinity];
  for (let i = 0; i < 108; ++i) {
    model.update({
      time: i * .0214, moving: i % 2 === 0, shotAge: ages[i % ages.length], aim: i * .89,
      fire: [0, .85, 1][Math.floor(i / 9) % 3], setupProgress: i % 9 / 8,
      turretKick: i % 4 / 3, wheelsState,
    });
    stage.updateMatrixWorld();
    stage.traverseVisible(node => {
      if (!node.isMesh) return;
      const positions = node.geometry.attributes.position;
      for (let j = 0; j < (node.isInstancedMesh ? node.count : 1); ++j) {
        if (node.isInstancedMesh) {
          node.getMatrixAt(j, world);
          world.premultiply(node.matrixWorld);
        } else world.copy(node.matrixWorld);
        for (let k = 0; k < positions.count; ++k) {
          point.fromBufferAttribute(positions, k).applyMatrix4(world);
          const r = Math.sqrt(point.x ** 2 + point.z ** 2);
          radius = Math.max(radius, r);
          above = Math.max(above, point.y * cos + r * sin);
          below = Math.max(below, -point.y * cos + r * sin);
        }
      }
    });
  }
  assert.ok(radius + 2 < width / 2 && above + 2 < top && below + 2 < height - top,
    kind + " exceeds packed vehicle tile");
}

for (const kind of ["tank", "scout_car", "command_car", "artillery", "mortar_team", "anti_tank_gun"]) {
  const { build } = await import("../../client/src/renderer/kj_" + kind + ".js");
  const reference = new ModelAtlas(T, gpu, new T.Scene(), camera, 320);
  const atlas = new VehicleAtlas(T, { ...gpu, shadowMap: { enabled: false } }, new T.Scene(), camera, 320, -Infinity, mergeGeometries);
  const model = build(T, kind, mergeGeometries);
  model.root.traverse(n => {
    if (n.isMesh) n.castShadow = n.receiveShadow = !n.material.isMeshBasicMaterial && !n.material.transparent;
  });
  const stage = new T.Group().add(model.root);
  const moving = {}, parked = {};
  const layer = rigLayer();
  for (let i = 0; i < 24; i++) {
    // Alternate between a rolling tank and a stopped one in the same scratch rig.
    const wheelsState = i % 2 ? moving : parked;
    const opts = { wheelsState, time: i * 0.521, moving: wheelsState === moving, shotAge: i % 11 * 0.038,
      aim: i * 0.3, fire: (i % 8) / 7, setupProgress: i % 9 / 8, turretKick: 0.33 };
    stage.rotation.y = i * 0.192;
    const expected = { model }, actual = { model };
    const before = [], after = [];
    const shadow = parts => ({ layer: { addModelPart(geom, matrix, state) {
      parts.push([geom.attributes.position.count, state.groundScale, ...matrix]);
    } } });
    const detailed = i % 4 < 2;
    model.update(opts);
    reference.push(stage, kind, expected, false, detailed ? shadow(before) : null);
    if (!detailed) model.update({ ...opts, gpuTracks: true });
    atlas.push(stage, kind, actual, false, detailed ? shadow(after) : null);
    assert.deepEqual(after.sort(), before.sort(), kind + " terrain casters");
    assert.deepEqual(actual.modelBounds, expected.modelBounds, kind + " picking");
    if (kind === "tank") {
      const rig = atlas.rigs.get(kind);
      const belt = rig.joints.find(j => j.belt);
      const travel = rig.data[i * rig.stride + belt.index * 16 + 3];
      assert.equal(travel > 0, wheelsState === moving, "tread phase is per tank");
    }
  }
  const rig = atlas.rigs.get(kind);
  for (const { mesh } of rig.batches) {
    if (!mesh.castShadow) continue;
    const shader = { vertexShader: T.ShaderLib.depth.vertexShader, uniforms: {} };
    mesh.customDepthMaterial.onBeforeCompile(shader);
    assert.equal(shader.uniforms.vehiclePalette.value, rig.texture);
    assert.match(shader.vertexShader, /mat4 vehiclePose/);
    assert.equal(mesh.customDepthMaterial.onBeforeCompile, mesh.material.onBeforeCompile);
  }
  atlas.resetPage();
  assert.equal(rig.count, 0);
  for (let i=0;i<129;i++) {
    model.update({wheelsState:moving,time:i/30,moving:true,gpuTracks:true});
    atlas.push(stage,kind,{model},false,{layer,x:i,y:10,scale:1,soil:0});
  }
  const [first,last]=layer.modelBatches.rigs.get(rig);
  assert.equal(first.count,128);
  assert.equal(last.count,1);
  assert.equal(last.data[0],128);
  let expectedCount = 0;
  model.root.traverse(node=>{
    if(node.castShadow && node.isMesh) expectedCount += (node.geometry.index?.count ?? node.geometry.attributes.position.count) * (node.isInstancedMesh ? node.count : 1);
  });
  assert.equal(first.mesh.geometry.indexBuffer.length,expectedCount);
  assert.ok(first.mesh.geometry.indexBuffer.length>0);
  for(const joint of rig.joints) {
    if(joint.belt) assert.equal(last.palette[16*joint.index+3],Math.fround(joint.belt.travel));
  }
  layer.modelBatches.flush({render(){}},null);
  assert.equal(first.mesh.geometry.instanceCount,128);
  assert.equal(first.count,0);
  assert.equal(last.mesh.geometry.instanceCount, 1);
  atlas.resetPage();
  atlas.push(stage, kind, {model}, false, {layer, x:1, y:0, scale:1, soil:0});
  layer.modelBatches.flush({render(){}}, null);
  assert.equal(first.mesh.geometry.instanceCount, 1);
  assert.equal(last.mesh.visible, false, "unused overflow batch cannot cast stale shadows");
  layer.modelBatches.flush({render(){assert.fail("empty frame");}}, null);
  assert.equal(first.mesh.visible, false);
  layer.modelBatches.destroy();
  for (const batch of [first,last]) {
    assert.ok(batch.source.disposed && batch.shader.disposed && batch.mesh.geometry.disposed);
  }
  checkOutlineReuse(atlas, stage, kind);
  let disposed = false;
  rig.texture.addEventListener("dispose", () => disposed = true);
  atlas.destroy();
  assert.ok(disposed && !atlas.scene.children.length);
  reference.destroy();
}

assert.doesNotMatch(rigProject("rig"), /gl_InstanceID %/);
let bytes = 0;
for (const kind of ["rifleman", "machine-gunner", "panzerfaust"]) {
  const asset = kind === "panzerfaust" ? "rifleman" : kind;
  const url = new URL("../../client/assets/experiments/rifleman-live-3d/" + asset + "-animated.glb", import.meta.url);
  const buffer = await readFile(url);
  const gltf = await new GLTFLoader().parseAsync(
    buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength), "",
  );
  const human = gltf.scene;
  const kit = kind === "panzerfaust" ? equipPanzerfaust(T, human) : null;
  mergeHuman(T, human, gltf, mergeGeometries);
  const shoes = ["shoe_l", "shoe_r"].map(n => human.getObjectByName(n));
  const muzzle = human.getObjectByName("MuzzleFire");
  const anchors = [...shoes, muzzle, ...(kit ? [kit.tip] : [])];
  if (kind === "machine-gunner") {
    prepareGunnerDeployment(T, human, gltf.animations);
    const track = (clip, joint) => gltf.animations.find(c => c.name === clip).tracks
      .find(t => t.name === joint + ".position").createInterpolant();
    const left = track("setup", "shoe_l"), right = track("setup", "shoe_r");
    const start = [left, right].map(t => [...t.evaluate(0)]);
    assert.ok(left.evaluate(.25)[1] > start[0][1] + .08);
    assert.ok(Math.abs(right.evaluate(.25)[2] - start[1][2]) < 1e-6);
    assert.ok(right.evaluate(.62)[1] > start[1][1] + .08);
    assert.ok(Math.abs(left.evaluate(.62)[2] - left.evaluate(1)[2]) < 1e-6);
    for (const [i, foot] of [left, right].entries()) {
      assert.ok(Math.abs(foot.evaluate(1)[2] - start[i][2] + .865) < 1e-5);
      assert.deepEqual([...foot.evaluate(0)], start[i]);
    }
    for (const joint of ["shoe_l", "shoe_r", "Pad0", "Pad1", "Pad2"]) {
      const deployed = [...track("setup", joint).evaluate(1)];
      const firing = track("shoot", joint);
      for (let i = 0; i <= 60; i++) assert.deepEqual([...firing.evaluate(i / 60)], deployed, joint);
    }
    for (const clip of ["setup", "shoot"]) {
      const cradle = track(clip, "Cradle");
      assert.ok(Math.abs(cradle.evaluate(1)[2]) < .1);
      if (clip === "shoot") assert.ok(Math.abs(cradle.evaluate(.5)[2]) < .1);
    }
  }
  const baked = bakeClips(T, human, gltf.animations, shoes, muzzle, kit, kind === "machine-gunner");
  if (kind === "machine-gunner") {
    const entity = { kind: "machine_gunner", setupState: "setting_up", x: 100, y: 200 };
    const sole = new T.Vector3();
    const view = new T.OrthographicCamera(-2, 2, 2, -2, 0.01, 30);
    view.position.set(0, Math.sin(MODEL_CAMERA_ELEVATION) * 5, Math.cos(MODEL_CAMERA_ELEVATION) * 5);
    view.lookAt(0, 0, 0);
    view.updateMatrixWorld();
    const groundBase = (1 - sole.project(view).y) / 2;
    const setup = baked.actions.get("setup");
    baked.pose(setup, 0);
    const packed = shoes.map(shoe => shoe.matrixWorld.clone());
    for (let heading = 0; heading < 16; heading++) {
      human.rotation.y = heading * Math.PI / 8;
      const previous = [];
      for (let i = 0; i <= 60; i++) {
        const t = i / 60;
        baked.pose(setup, t);
        const packedBase = infantrySoleBase(packed, view, sole, human.matrix);
        const anchor = gunnerDeploymentAnchor(T, entity, { setupVisual: { frameProgress: t } }, t, packedBase, groundBase);
        if (i === 0) {
          const live = infantrySoleBase(shoes.map(shoe => shoe.matrixWorld), view, sole);
          assert.ok(Math.abs(anchor.base - live) < 1e-6);
          assert.ok(anchor.y > entity.y);
        }
        if (i === 60) assert.deepEqual(anchor, { x: entity.x, y: entity.y, base: groundBase });
        for (const [j, shoe] of shoes.entries()) {
          const point = sole.setFromMatrixPosition(shoe.matrixWorld).project(view);
          const pixels = (view.top - view.bottom) * INFANTRY_MODEL_WORLD_PX_PER_METER;
          const foot = new T.Vector2(point.x * pixels / 2, anchor.y + ((1 - point.y) / 2 - anchor.base) * pixels);
          if (i) assert.ok(foot.distanceTo(previous[j]) < 2, "setup jump at heading " + heading);
          previous[j] = foot;
        }
      }
    }
  }
  bytes += baked.texture.image.data.byteLength;
  const atlas = new ModelAtlas(T, gpu, new T.Scene(), camera, 192, 1.21, mergeGeometries);
  const layer = rigLayer();
  human.traverse(n=>{if(n.isMesh)n.castShadow=!n.material.isMeshBasicMaterial&&!n.material.transparent;});
  const mixer = new T.AnimationMixer(human);
  const positions = () => anchors.map(n => new T.Vector3().setFromMatrixPosition(n.matrixWorld));
  for (const [name, action] of baked.actions) {
    const windup = name === "windup", launch = name === "launch";
    const clip = gltf.animations.find(c => c.name === (windup || launch ? "shoot" : name));
    const source = mixer.clipAction(clip);
    if (action.once) {
      source.setLoop(T.LoopOnce, 1);
      source.clampWhenFinished = true;
    }
    for (const phase of [0, 0.173, 0.431, 0.867, 1]) {
      const t = phase * action.duration;
      const loaded = windup || launch || phase > 0.3;
      const draw = windup ? T.MathUtils.smoothstep(t, 0, 0.68) : launch ? 1 - T.MathUtils.smoothstep(t, 0.65, 1) : 0;
      human.rotation.y = phase * 5;
      // The kit changes the sampled rifle transform. Restore it between units.
      mixer.stopAllAction();
      source.reset().play();
      mixer.setTime(windup ? Math.min(0.297, t * 0.78) : launch ? 0.35 + t * 0.55 : t);
      kit?.pose(draw, launch, loaded, clip.name, phase);
      human.updateMatrixWorld(true);
      const expected = positions();
      let indices = 0;
      human.traverseVisible(n => {
        if (n.isMesh) indices += n.geometry.index?.count ?? n.geometry.attributes.position.count;
      });
      baked.pose(action, t, loaded, launch, draw === 0);
      positions().forEach((p, i) => assert.ok(p.distanceTo(expected[i]) < 0.002, kind + " " + name + " anchor " + i));
      human.baked = baked;
      const instance = {};
      atlas.push(human, kind, instance, name === "trench",{layer,x:2,y:3,scale:1,soil:1.21});
      const [caster] = [...layer.modelBatches.rigs.values()][0];
      assert.equal(caster.source.resource,baked.texture.image.data);
      assert.equal(caster.data[7],Math.fround(1.21));
      assert.equal(caster.data[6] & 4, loaded && !launch ? 4 : 0);
      assert.ok(caster.mesh.geometry.indexBuffer.length>0);
      layer.modelBatches.flush({render(){}},null);
      assert.ok(instance.modelBounds.every(Number.isFinite));
      let drawn = 0;
      for (const batch of atlas.batches.values()) drawn += batch.count * batch.geometry.index.count;
      assert.equal(drawn, indices, kind + " " + name + " part visibility");
      atlas.resetPage();
    }
  }
  for (const batch of atlas.batches.values()) {
    const shader = { ...T.ShaderLib.standard, uniforms: {} };
    batch.material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.posePalette.value, baked.texture);
    assert.match(shader.vertexShader, /mat4 posed/);
  }
  if (kind === "machine-gunner") {
    const instance = {};
    const pads = ["Pad0", "Pad1", "Pad2", "Cradle", "Strut0", "Brace1"].map(name =>
      human.getObjectByName(name).getObjectByProperty("isMesh", true));
    const planted = [];
    const heights = [[], []];
    for (let i = 0; i <= 72; i++) {
      const yaw = Math.PI * i / 36;
      human.rotation.y = yaw;
      const turn = gunnerTurn(T, instance, yaw, 1, i * 50);
      const firing = i % 2;
      baked.pose(baked.actions.get(firing ? "shoot" : "setup"), firing ? i / 72 : 1, false, false, true, turn);
      const [left, right, tip] = positions();
      heights[0].push(left.y);
      heights[1].push(right.y);
      assert.ok(tip.x * Math.sin(yaw) + tip.z * Math.cos(yaw) > .98 * Math.hypot(tip.x, tip.z), "barrel points at target");
      const masks = [];
      atlas.push(human, kind, instance, false, { layer: {
        addRig(rig, shadow, matrix, row, weight, mask) {
          assert.ok(masks.every(other => !(mask & other)), "casters draw once");
          masks.push(mask);
        },
      } });
      assert.ok(masks.length >= 2);
      pads.forEach((mesh, j) => {
        if (!i) planted.push(mesh.matrixWorld.clone());
        assert.ok(mesh.matrixWorld.elements.every((v, k) => Math.abs(v - planted[j].elements[k]) < 1e-5),
          "tripod stays planted during tracking and recoil");
      });
      atlas.resetPage();
    }
    for (const foot of heights) assert.ok(Math.max(...foot) - Math.min(...foot) > .08);
    assert.ok(gunnerTurn(T, instance, Math.PI * 2, 1, 4000).shift === 0);
    assert.equal(gunnerTurn(T, instance, 1, 0, 4100), null);
    assert.equal(gunnerTurn(T, instance, 1, 1, 4200).yaw, 1);

    // Fold after tracking across the opposite heading. The cradle must
    // follow the gun even while the tripod still has a different yaw.
    const setup = baked.actions.get("setup");
    const cradle = human.getObjectByName("Cradle");
    const mount = pads[3];
    const joint = new T.Matrix4();
    for (let node = mount; node !== cradle; node = node.parent) joint.premultiply(node.matrix);
    joint.invert();
    let previous;
    for (let i = 0; i <= 40; i++) {
      const t = .89 - i * .01;
      const yaw = 1 + Math.PI + (i - 20) * .001;
      human.rotation.y = yaw;
      const turn = gunnerTurn(T, instance, yaw, t, 4300 + i * 16);
      baked.pose(setup, t, false, false, true, turn);
      atlas.push(human, kind, instance);
      const center = new T.Vector3().setFromMatrixPosition(mount.matrixWorld.clone().multiply(joint));
      assert.ok(center.distanceTo(new T.Vector3().setFromMatrixPosition(cradle.matrixWorld)) < 1e-5,
        "folding tripod stays attached at the cradle");
      const pad = new T.Vector3().setFromMatrixPosition(pads[0].matrixWorld);
      if (previous) assert.ok(pad.distanceTo(previous) < .15, "teardown keeps a continuous turn");
      previous = pad;
      atlas.resetPage();
    }
  }
  checkOutlineReuse(atlas, human, kind);
  if (kind === "rifleman") {
    const captureFall = (action, age) => {
      action.sample(action.duration * 0.43);
      if (age === null) muzzle.visible = false;
      else fallPose(T, human, age);
      const instance = {};
      atlas.push(human, kind, instance, false, null, undefined, true);
      assert.ok(instance.modelBounds.every(Number.isFinite));
      assert.equal(muzzle.visible, false);
      const matrices = [];
      human.traverseVisible(node => {
        if (node.isMesh) matrices.push(...node.matrixWorld.elements);
      });
      atlas.resetPage();
      return matrices;
    };
    for (const [name, action] of baked.actions) {
      const live = captureFall(action, null);
      const start = captureFall(action, 0);
      assert.deepEqual(start, live, name + " preserves the last live pose");
      const mid = captureFall(action, 240);
      const end = captureFall(action, 500);
      assert.ok(end.length && end.every(Number.isFinite));
      assert.notDeepEqual(start, end);
      assert.deepEqual(captureFall(action, 240), mid, name + " inherits no previous fall transforms");
    }
  }
  if (kind !== "rifleman") {
    const gunner = kind === "machine-gunner";
    const model = { human, kit, actions: baked.actions,
      stances: gunner ? gunnerStances(T, human, gltf.animations) : null };
    for (const [clip, action] of baked.actions) {
      const mounted = gunner && ["shoot", "setup"].includes(clip);
      const pose = { clip, gunner, mounted, loaded: !!kit, t: action.duration * .53,
        facing: .68, turn: mounted ? { yaw: -.24, shift: .42 } : null };
      const frame = age => {
        drawInfantryPose(T, model, pose, age);
        human.updateMatrixWorld(true);
        const matrices = [];
        human.traverseVisible(n => { if (n.isMesh) matrices.push(...n.matrixWorld.elements); });
        assert.ok(matrices.length && matrices.every(Number.isFinite));
        assert.equal(muzzle.visible, false);
        return matrices;
      };
      const start = frame(0);
      const pad = gunner && human.getObjectByName("Pad0");
      const initial = pad && pad.matrixWorld.clone();
      const end = frame(520);
      assert.notDeepEqual(start, end);
      if (mounted) assert.deepEqual(pad.matrixWorld, initial);
      assert.deepEqual(frame(0), start, kind + " resets after " + clip);
      if (kit) {
        drawInfantryPose(T, model, { ...pose, loaded: false }, 200);
        assert.equal(kit.tube.visible, false);
      }
    }
  }
  const [rig, group] = [...layer.modelBatches.rigs][0];
  const palette = group[0].source;
  for (let i = 0; i < 513; i++) {
    layer.addRig(rig, {x:i, y:5, scale:1, groundScale:1, soil:0}, human.matrix, 0, 0, 1);
  }
  layer.modelBatches.flush({render(){}}, null);
  assert.equal(group.length, 1, "overflow reuses the immutable clip texture");
  assert.equal(group[0].source, palette);
  assert.equal(group[0].mesh.geometry.instanceCount, 513);
  assert.equal(group[0].buffer.size, 513 * 24);
  assert.equal(group[0].buffer.data[512 * 24], 512);
  assert.equal(group[0].buffer.data[24], 1);
  atlas.destroy();
  layer.modelBatches.destroy();
  assert.ok(palette.disposed);
  baked.texture.dispose();
}
assert.ok(bytes < 21_000_000, "retain only the compact pose palette for all three rigs");
console.log("GPU unit poses, anchors, picking, shadows and teardown passed");
