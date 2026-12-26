import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as T from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { GLTFLoader } from "../../client/assets/experiments/rifleman-live-3d/three/loaders/GLTFLoader.js";
import { mergeGeometries } from "../../client/assets/experiments/rifleman-live-3d/three/utils/BufferGeometryUtils.js";
import { ModelBatches } from "../../client/src/renderer/model_batches.js";
import { posedGroupMatrix, VehicleBatches } from "../../client/src/renderer/vehicle_batches.js";
import { addLoadedOutline, equipPanzerfaust } from "../../client/src/renderer/panzerfaust_model.js";
import { mergeHuman } from "../../client/src/renderer/merge_infantry.js";
import { gunnerTurn, gunnerDeploymentAnchor, infantrySoleBase, prepareGunnerDeployment } from "../../client/src/renderer/gunner_deployment.js";
import { MODEL_CAMERA_ELEVATION } from "../../client/src/renderer/model_lighting.js";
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
  update() { this.updates = (this.updates ?? 0) + 1; }
  resize(width, height) { this.width = width; this.height = height; }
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
function checkShadowReplay(models, model, kind) {
  const instance = { model };
  const capture = () => {
    const parts = [];
    const layer = { addModelPart(geometry, matrix) {
      parts.push([geometry.attributes.position.count, ...matrix]);
    } };
    models.push(model, kind, instance, false, { layer });
    models.reset();
    return parts;
  };
  const parts = capture();
  assert.ok(parts.length);
  assert.deepEqual(capture(), parts, kind + " replays every CPU shadow caster");
  assert.equal("modelBounds" in instance, false);
}

const camera = new T.OrthographicCamera(-65, 65, 65, -65, 0.01, 500);
camera.position.set(0, 140, 145);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld();

// An MSAA shadow lookup can sample a different light-grid tile. Hidden
// buildings keep their geometry and exact Float32 pose, even on a mixed page.
{
  const page = new VehicleBatches(T, new T.Scene(), camera, 192, mergeGeometries);
  page.selfShadow = true;
  const stage = new T.Group(), root = new T.Group();
  stage.add(root);
  const material = new T.MeshStandardMaterial();
  const base = new T.Mesh(new T.BoxGeometry(), material);
  const rotor = new T.InstancedMesh(new T.BoxGeometry(), material, 2);
  const pane = new T.Mesh(new T.PlaneGeometry(), new T.MeshBasicMaterial());
  base.castShadow = rotor.castShadow = true;
  root.add(base, rotor, pane);
  root.rotation.y = 0.715;
  rotor.position.y = 8;
  rotor.setMatrixAt(0, new T.Matrix4().makeTranslation(1.25, 0, 0));
  rotor.setMatrixAt(1, new T.Matrix4().makeTranslation(-1.25, 0, 0));
  const instance = { model: { root } };
  page.begin({}, null);
  page.pushBuildingDepth(stage, instance);
  rotor.visible = false;
  page.pushBuildingDepth(stage, instance);
  const [depth] = page.prepareBatches();
  assert.equal(page.active.length, 1);
  assert.equal(depth.count, 2);
  assert.equal(depth.layers.test(camera.layers), false);
  assert.ok(depth.castShadow && depth.customDepthMaterial);
  assert.equal(depth.geometry.index.count, 3 * 36);
  const rig = page.rigs.get(root);
  const joints = depth.geometry.getAttribute("jointIndex");
  const indices = [...new Set(joints.array)];
  assert.equal(indices.length, 3);
  for (const [i, index] of indices.entries()) {
    const m = i === 0 ? base.matrixWorld.clone() : rotor.matrixWorld.clone();
    if (i) {
      const inner = new T.Matrix4();
      rotor.getMatrixAt(i - 1, inner);
      m.multiply(inner);
    }
    m.elements[12] += page.offsets[1][0];
    m.elements[14] += page.offsets[1][1];
    assert.deepEqual(rig.data.slice(16 * index, 16 * index + 16), Float32Array.from(m.elements));
    assert.equal(rig.data[rig.stride + 16 * index + 15], i === 0 ? 1 : 0);
  }
  page.reset();
  page.push(stage, "test-building", instance, false, null);
  assert.ok(page.prepareBatches().every(mesh => mesh.layers.test(camera.layers)));
  assert.equal(depth.visible, false);
  page.destroy();
}

for (const kind of ["tank", "scout_car", "command_car", "artillery", "mortar_team", "anti_tank_gun"]) {
  const { build } = await import("../../client/src/renderer/kj_" + kind + ".js");
  const reference = new ModelBatches(T, new T.Scene(), camera, 320);
  const models = new VehicleBatches(T, new T.Scene(), camera, 320, mergeGeometries);
  const model = build(T, kind, mergeGeometries);
  model.root.traverse(n => {
    if (n.isMesh) n.castShadow = n.receiveShadow = !n.material.isMeshBasicMaterial && !n.material.transparent;
  });
  const stage = new T.Group().add(model.root);
  const layer = rigLayer();
  for (let i = 0; i < 24; i++) {
    // Alternate between a rolling tank and a stopped one in the same scratch rig.
    const moving = i % 2 === 1;
    const opts = { wheelTravel: moving ? (i % 4 === 1 ? i : -i) : 0, time: i * 0.521, moving, shotAge: i % 11 * 0.038,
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
    const anchors = [model.muzzle, model.pintleMuzzle, model.lights?.[0]].filter(Boolean);
    // Avoid accidentally testing a pose populated by the reference batch.
    for (const group of anchors) group.matrixWorld.elements.fill(NaN);
    models.push(stage, kind, actual, false, detailed ? shadow(after) : null);
    const poses = anchors.map(group => posedGroupMatrix(group).clone());
    for (const [index, group] of anchors.entries()) {
      assert.ok(group.isGroup);
      group.updateWorldMatrix(true, false);
      assert.deepEqual(poses[index], group.matrixWorld, kind + " posed muzzle or headlamp");
    }
    assert.deepEqual(after.sort(), before.sort(), kind + " terrain casters");
    if (kind === "tank") {
      const rig = models.rigs.get(kind);
      const belt = rig.joints.find(j => j.belt);
      const travel = rig.data[i * rig.stride + belt.index * 16 + 3];
      assert.equal(travel > 0, moving, "tread phase is per tank");
    }
  }
  const rig = models.rigs.get(kind);
  models.prepareBatches();
  assert.equal(rig.texture.image.height, 32);
  const version = rig.texture.version;
  assert.deepEqual(models.prepareBatches(), rig.batches.map(b => b.mesh), "repeated preparation keeps one entry per material");
  assert.equal(rig.texture.version, version, "unchanged palette stays on GPU");
  for (const { mesh, copies } of rig.batches) {
    assert.equal(mesh.directCopies, copies);
    if (mesh.streamOwner) {
      assert.equal(mesh.streamOwner.directCopies, copies);
      assert.equal(mesh.directSlots, mesh.streamOwner.directSlots);
    }
    assert.equal(mesh.count, 24 * copies);
    assert.equal(mesh.directSlots[23], 23);
    if (!mesh.castShadow) continue;
    const shader = { vertexShader: T.ShaderLib.depth.vertexShader, uniforms: {} };
    mesh.customDepthMaterial.onBeforeCompile(shader);
    assert.equal(shader.uniforms.vehiclePalette.value, rig.texture);
    assert.match(shader.vertexShader, /mat4 vehiclePose/);
    assert.equal(mesh.customDepthMaterial.onBeforeCompile, mesh.material.onBeforeCompile);
  }
  models.reset();
  assert.equal(rig.count, 0);
  assert.ok(rig.batches.every(({ mesh }) => !mesh.visible && !mesh.count));
  for (let i=0;i<129;i++) {
    model.update({wheelTravel:i,time:i/30,moving:true,gpuTracks:true,
      aim:i * 0.1, turretKick:0.33, shotAge:0.065});
    models.push(stage,kind,{model},false,{layer,x:i,y:10,scale:1,soil:0});
  }
  const [first,last]=layer.modelBatches.rigs.get(rig);
  assert.equal(first.count,128);
  assert.equal(last.count,1);
  assert.equal(last.data[0],128);
  let expectedCount = 0;
  model.root.traverse(node=>{
    if(node.castShadow && node.isMesh) expectedCount += (node.geometry.index?.count ?? node.geometry.attributes.position.count) * (node.isInstancedMesh ? node.count : 1);
  });
  if (kind === "tank") {
    const geometry = first.mesh.geometry;
    assert.ok(geometry.indexBuffer.length < expectedCount / 10);
    const tags = geometry.attributes.aJoint.buffer;
    const joints = new Set();
    for (let k = 0; k < tags.length; k += 2) {
      joints.add(rig.joints[tags[k]].node);
      assert.equal(tags[k+1], -1, "terrain silhouette is independent of shoe phase");
    }
    const gun = model.muzzle.parent, turret = gun.parent, hull = turret.parent;
    assert.equal(joints.size, 4);
    for (const node of [gun, turret, hull, hull.parent]) assert.ok(joints.has(node));
    assert.equal(geometry.indexBuffer.length, 564 * 3);
    assert.ok(geometry.attributes.aCorner.buffer.every(Number.isFinite));
    assert.ok(geometry.indexBuffer.every(index => index < tags.length / 2));
  } else assert.equal(first.mesh.geometry.indexBuffer.length,expectedCount);
  assert.ok(first.mesh.geometry.indexBuffer.length>0);
  for(const joint of rig.joints) {
    if (!joint.visible) continue;
    const offset = 16 * joint.index;
    assert.deepEqual(last.palette.slice(offset, offset + 16), new Float32Array(joint.node.matrixWorld.elements));
  }
  layer.modelBatches.flush({render(){}},null);
  assert.equal(first.source.height, 128);
  assert.equal(last.source.height, 1);
  assert.equal(first.mesh.geometry.instanceCount,128);
  models.prepareBatches();
  assert.equal(rig.texture.image.height, models.capacity);
  assert.ok(rig.texture.version > version);
  assert.equal(first.count,0);
  assert.equal(last.mesh.geometry.instanceCount, 1);
  models.reset();
  models.push(stage, kind, {model}, false, {layer, x:1, y:0, scale:1, soil:0});
  layer.modelBatches.flush({render(){}}, null);
  assert.equal(first.mesh.geometry.instanceCount, 1);
  assert.equal(first.source.height, 128, "keep storage after shrinking the roster");
  const uploads = first.source.updates;
  models.reset();
  models.push(stage, kind, {model}, false, {layer, x:2, y:0, scale:1, soil:0});
  layer.modelBatches.flush({render(){}}, null);
  assert.equal(first.source.updates, uploads, "movement alone keeps local pose");
  assert.equal(first.buffer.data[0], 2);
  assert.equal(last.mesh.visible, false, "unused overflow batch cannot cast stale shadows");
  layer.modelBatches.flush({render(){assert.fail("empty frame");}}, null);
  assert.equal(first.mesh.visible, false);
  layer.modelBatches.destroy();
  for (const batch of [first,last]) {
    assert.ok(batch.source.disposed && batch.shader.disposed && batch.mesh.geometry.disposed);
  }
  checkShadowReplay(models, stage, kind);
  let disposed = false;
  rig.texture.addEventListener("dispose", () => disposed = true);
  models.destroy();
  assert.ok(disposed && !models.scene.children.length);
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
  const outline = kit && addLoadedOutline(T, kit.head);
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
  outline?.removeFromParent();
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
  const models = new ModelBatches(T, new T.Scene(), camera, 192, mergeGeometries);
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
      if (name === "run") {
        // The fall sampler includes the procedural jog and carried launcher.
        action.sample(t);
        if (kit) kit.tube.visible = loaded;
      } else kit?.pose(draw, launch, loaded, clip.name, phase);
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
      models.push(human, kind, instance, name === "trench",{layer,x:2,y:3,scale:1,soil:1.21});
      const [caster] = [...layer.modelBatches.rigs.values()][0];
      assert.equal(caster.source.resource,baked.texture.image.data);
      assert.equal(caster.data[7],Math.fround(1.21));
      assert.equal(caster.data[6] & 4, loaded && !launch ? 4 : 0);
      assert.ok(caster.mesh.geometry.indexBuffer.length>0);
      layer.modelBatches.flush({render(){}},null);
      let drawn = 0;
      for (const batch of models.batches.values()) drawn += batch.count * batch.geometry.index.count;
      if (outline) {
        const rims = [...models.batches.values()].filter(batch => batch.material.isMeshBasicMaterial);
        assert.equal(rims.length, 1);
        const [rim] = rims;
        assert.equal(rim.count, loaded && !launch ? 1 : 0);
        assert.equal(rim.instanceMatrix, rim.streamOwner.instanceMatrix);
        assert.equal(rim.material.opacity, 0.74);
        assert.equal(rim.material.depthWrite, false);
        assert.equal(rim.material.side, T.BackSide);
        if (loaded && !launch) indices += outline.geometry.index.count;
      }
      assert.equal(drawn, indices, kind + " " + name + " part visibility");
      models.reset();
    }
  }
  // A second draw group shares the baked animation but owns its own
  // counts and buffers, even when the same scratch rig feeds both groups.
  const overflow = new ModelBatches(T, new T.Scene(), camera, 192, mergeGeometries);
  const paints = new Map();
  human.traverse(node => {
    if (node.material?.userData.teamPaint) paints.set(node.material.color, node.material.color.clone());
  });
  for (const color of paints.keys()) color.setRGB(1, 0, 0);
  overflow.push(human, kind, {});
  for (const color of paints.keys()) color.setRGB(0, 0, 1);
  overflow.push(human, kind, {});
  for (const [color, initial] of paints) color.copy(initial);
  overflow.prepareBatches();
  const active = overflow.scene.children.filter(mesh => mesh.visible);
  assert.ok(active.length);
  assert.deepEqual(overflow.prepareBatches(), active, "include shared streams once per active material");
  assert.ok(active.every(mesh => mesh.count === 2 && mesh.directSlots[1] === 1));
  assert.ok(active.some(mesh => mesh.fixedColor) && active.some(mesh => !mesh.fixedColor));
  for (const mesh of active) {
    const rgb = mesh.instanceColor.array;
    if (mesh.fixedColor) {
      assert.ok(rgb.every(x => x === 1), "fixed vertex colors keep a neutral multiplier across capacity");
      assert.equal(mesh.instanceColor.version, 0, "no per-frame upload for fixed multipliers");
    } else {
      assert.deepEqual([...rgb.slice(0, 6)], [1, 0, 0, 0, 0, 1], "team paint follows each instance");
    }
    if (mesh.streamOwner) assert.equal(mesh.directSlots, mesh.streamOwner.directSlots);
  }
  assert.ok(models.scene.children.every(mesh => mesh.count === 0));
  overflow.destroy();
  for (const batch of models.batches.values()) {
    const shader = { ...(batch.material.isMeshBasicMaterial ? T.ShaderLib.basic : T.ShaderLib.standard), uniforms: {} };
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
      models.push(human, kind, instance, false, { layer: {
        addRig(rig, shadow, matrix, row, weight, mask) {
          assert.ok(masks.every(other => !(mask & other)), "casters draw once");
          masks.push(mask);
        },
      } });
      assert.ok(masks.length >= 2);
      models.reset();
      // CPU shadow fallback materializes the matrices checked below.
      models.push(human, kind, instance, false, { layer: { addModelPart() {} } });
      pads.forEach((mesh, j) => {
        if (!i) planted.push(mesh.matrixWorld.clone());
        assert.ok(mesh.matrixWorld.elements.every((v, k) => Math.abs(v - planted[j].elements[k]) < 1e-5),
          "tripod stays planted during tracking and recoil");
      });
      models.reset();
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
      models.push(human, kind, instance, false, { layer: { addModelPart() {} } });
      const center = new T.Vector3().setFromMatrixPosition(mount.matrixWorld.clone().multiply(joint));
      assert.ok(center.distanceTo(new T.Vector3().setFromMatrixPosition(cradle.matrixWorld)) < 1e-5,
        "folding tripod stays attached at the cradle");
      const pad = new T.Vector3().setFromMatrixPosition(pads[0].matrixWorld);
      if (previous) assert.ok(pad.distanceTo(previous) < .15, "teardown keeps a continuous turn");
      previous = pad;
      models.reset();
    }
  }
  checkShadowReplay(models, human, kind);
  if (kind === "rifleman") {
    const captureFall = (action, age) => {
      action.sample(action.duration * 0.43);
      if (age === null) muzzle.visible = false;
      else fallPose(T, human, age);
      const instance = {};
      models.push(human, kind, instance, false, null, true);
      assert.equal(muzzle.visible, false);
      const matrices = [];
      human.traverseVisible(node => {
        if (node.isMesh) matrices.push(...node.matrixWorld.elements);
      });
      models.reset();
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
  models.destroy();
  layer.modelBatches.destroy();
  assert.ok(palette.disposed);
  baked.texture.dispose();
}
assert.ok(bytes < 21_000_000, "retain only the compact pose palette for all three rigs");
console.log("GPU unit poses, anchors, shadows and teardown passed");
