import { writeColor } from "./resident_stream.js";
import { addGestures } from "./infantry_gestures.js";
import { gunnerShiftSampler } from "./gunner_deployment.js";
import { supportVertices } from "./model_outline.js";

// Each loaded infantry clip drives every joint. Use Three's own interpolants
// at the exact requested time, without stopping and rebinding a mixer per unit.
function sampleClip(root, clip) {
  const tracks = clip.tracks.map(track => {
    const [name, field] = track.name.split(".");
    const target = root.getObjectByName(name)[field];
    const curve = track.createInterpolant(new Float64Array(track.getValueSize()));
    return { target, curve };
  });
  return time => {
    for (let i = 0; i < tracks.length; i++) {
      const { target, curve } = tracks[i];
      target.fromArray(curve.evaluate(time));
    }
  };
}

// Bake the existing rigid clips in model coordinates, without entity yaw.
// Subdivide authored intervals to limit error when interpolating rotations.
export function bakeClips(T, human, clips, shoes, muzzle, kit, gunner, gestures, glasses) {
  // Keep interpolants to reconstruct the final pose when a visible soldier dies.
  const actions = new Map(clips.map(clip => [clip.name, {
    duration: clip.duration,
    once: gunner && ["setup", "shoot", "trench"].includes(clip.name),
    sample: sampleClip(human, clip),
  }]));
  if (glasses) {
    const idle = actions.get("idle").sample;
    const run = actions.get("run");
    const stride = run.sample;
    actions.clear();
    actions.set("run", { duration: run.duration, sample(time) {
      stride(time);
      glasses(0, Math.sin(time * 4 * Math.PI / run.duration));
    } });
    actions.set("focus", { duration: 1, once: true, steps: 60, sample(lift) {
      idle(.1);
      glasses(lift);
    } });
  }
  const { tube, head } = kit ?? {};
  const BODY = 1, TUBE = 2, HEAD = 4, FLASH = 8, TRIPOD = 16, LEGS = 32, SMOKE = 64;
  function group(node) {
    if (node.userData.gesture) return SMOKE;
    for (let p = node; p; p = p.parent) {
      if (gunner && /^(Cradle|(?:Pad|Strut|Brace)[0-2])$/.test(p.name)) return TRIPOD;
      if (gunner && /^(leg|boot|shoe)_[lr]$/.test(p.name)) return LEGS;
      if (p === head) return HEAD;
      if (p === tube) return TUBE;
      if (p === muzzle) return FLASH;
    }
    return BODY;
  }
  if (kit) {
    const shoot = actions.get("shoot").sample;
    for (const [name, action] of actions) {
      const sample = action.sample;
      action.sample = time => {
        sample(time);
        kit.pose(0, false, true, name, time / action.duration);
      };
    }
    actions.set("windup", { duration: 1, once: true, sample(progress) {
      shoot(Math.min(0.297, progress * 0.78));
      kit.pose(T.MathUtils.smoothstep(progress, 0, 0.68), false, true, "shoot", 0);
    } });
    actions.set("launch", { duration: 1, once: true, sample(release) {
      shoot(0.35 + release * 0.55);
      kit.pose(1 - T.MathUtils.smoothstep(release, 0.65, 1), true, true, "shoot", 0);
    } });
  }
  if (gestures) addGestures(T, human, actions, gestures, kit);
  function pickable(node) {
    if (node.material.isMeshBasicMaterial || node.material.transparent) return false;
    for (let p = node; p; p = p.parent) if (p.userData.excludeFromPicking) return false;
    return true;
  }
  const parts = [];
  human.traverse(node => {
    if (node.isMesh) parts.push({ node, mask: group(node), support: pickable(node) ? supportVertices(node.geometry) : null, part: parts.length });
  });
  const nodes = [...parts.map(item => item.node), ...shoes, muzzle];
  if (kit) nodes.push(kit.tip);
  const cradle = gunner && human.getObjectByName("Cradle");
  if (cradle) nodes.push(cradle);
  const stride = nodes.length * 16;
  let rows = 0;
  for (const action of actions.values()) {
    action.start = rows;
    action.steps ??= Math.max(1, Math.round(action.duration * 60)) * 8;
    rows += action.steps + 1;
  }
  const plantedRow = rows + 1;
  const data = new Float32Array(stride * (rows + (gunner ? 3 : 0)));
  function bakeRow(row) {
    human.updateMatrixWorld(true);
    for (let j = 0; j < nodes.length; ++j)
      nodes[j].matrixWorld.toArray(data, row * stride + j * 16);
  }
  if (gunner) {
    const sample = gunnerShiftSampler(T, human, clips.find(c => c.name === "setup"));
    for (const side of ["l", null, "r"]) {
      sample(side);
      bakeRow(rows++);
    }
  }
  for (const action of actions.values()) {
    for (let i = 0; i <= action.steps; ++i) {
      action.sample(i * action.duration / action.steps);
      bakeRow(action.start + i);
    }

  }
  const texture = new T.DataTexture(data, stride / 4, rows, T.RGBAFormat, T.FloatType);
  texture.needsUpdate = true;
  const local = new T.Matrix4();
  const body = { matrix: human.matrix };
  const tripod = { matrix: new T.Matrix4() };
  const legs = { matrix: human.matrix };
  const pivot = new T.Vector3(), offset = new T.Vector3();
  let turning, visible;
  function transform(mask) {
    if (turning && mask === TRIPOD) return tripod;
    if (turning && mask === LEGS) return legs;
    return body;
  }
  function project(node, index, mask) {
    const { matrix, row, weight } = transform(mask);
    const j = row * stride + index * 16;
    const e = local.elements;
    for (let k = 0; k < 16; k++) e[k] = data[j+k] + weight * (data[j+k+stride] - data[j+k]);
    node.matrixWorld.multiplyMatrices(matrix, local);
    return local;
  }
  const groups = new WeakMap();
  const shadowRig = { parts, texture, stride };
  return {
    texture, actions,
    pose(action, t, loaded, spent, flash = true, turn = null) {
      visible = BODY | (action.smoking ? SMOKE : 0) | (gunner ? TRIPOD | LEGS : 0) | (flash ? FLASH : 0) | (loaded ? TUBE | (spent ? 0 : HEAD) : 0);
      human.updateMatrix();
      const u = t / action.duration;
      const frame = action.steps * (action.once ? Math.min(1, Math.max(0, u)) : u - Math.floor(u));
      const i = Math.min(action.steps - 1, Math.floor(frame));
      body.row = action.start + i;
      body.weight = frame - i;
      turning = turn;
      if (turn) {
        tripod.matrix.makeRotationY(turn.yaw);
        tripod.row = action === actions.get("shoot") ? plantedRow : body.row;
        tripod.weight = action === actions.get("shoot") ? 0 : body.weight;
        const first = turn.shift < 0 ? -1 : 0;
        legs.row = turn.shift ? plantedRow + first : body.row;
        legs.weight = turn.shift ? turn.shift - first : body.weight;
      }
      for (let n = parts.length; n < nodes.length; ++n) {
        const node = nodes[n];
        const model = project(node, n, n < parts.length + shoes.length ? LEGS : BODY);
        if (turn && node === cradle && action === actions.get("setup")) {
          // The folding cradle moves off the yaw axis. Rotate the supports
          // around that joint so they stay attached to the carried gun.
          pivot.setFromMatrixPosition(model).applyMatrix4(tripod.matrix);
          offset.setFromMatrixPosition(node.matrixWorld).sub(pivot);
          tripod.matrix.setPosition(offset);
        }
      }
    },
    push(models, kind, entrenched, shadow) {
      let batches = groups.get(models);
      if (!batches) groups.set(models, batches = {});
      const list = batches[entrenched] ??= compile(models, kind, parts, texture, entrenched);
      for (const batch of list) {
        if (!(batch.mask & visible)) continue;
        const index = batch.count++;
        if (!batch.instanceColor) batch.setColorAt(index, batch.paint);
        else if (!batch.fixedColor) writeColor(batch.instanceColor.array, index, batch.paint);
        if (batch.streamOwner) {
          if (index === 0) models.register(batch, index);
          continue;
        }
        models.register(batch, index);
        const { matrix, row, weight } = transform(batch.mask);
        batch.setMatrixAt(index, matrix);
        const a = batch.instanceMatrix.array;
        a[index*16+3] = row;
        a[index*16+7] = weight;
      }
      if (shadow?.layer.addRig) {
        // Reuse the same immutable palette and caster geometry for each mask.
        let mask = visible & ~SMOKE;
        if (turning) {
          shadow.layer.addRig(shadowRig, shadow, tripod.matrix, tripod.row, tripod.weight, TRIPOD);
          mask &= ~TRIPOD;
          if (turning.shift) {
            shadow.layer.addRig(shadowRig, shadow, legs.matrix, legs.row, legs.weight, LEGS);
            mask &= ~LEGS;
          }
        }
        shadow.layer.addRig(shadowRig, shadow, body.matrix, body.row, body.weight, mask);
        shadow = null;
      }
      if (!models.outline.sampling && !shadow) return;
      // The same texture backing data drives selection and detailed shadows.
      // Reuse the sparse support vertices instead of baking every vertex
      // into every frame of every clip.
      for (const item of parts) {
        const mesh = item.node;
        if (!(item.mask & visible)) continue;
        if (!(models.outline.sampling && item.support) && !(shadow && mesh.castShadow)) continue;
        project(mesh, item.part, item.mask);
        if (models.outline.sampling && item.support) models.outline.add(item.support, mesh.matrixWorld);
        if (shadow && mesh.castShadow) shadow.layer.addModelPart(mesh.geometry, mesh.matrixWorld.elements, shadow);
      }
    },
  };
}

function compile(models, kind, parts, texture, entrenched) {
  const T = models.T;
  const groups = new Map();
  for (const item of parts) {
    const m = item.node.material;
    const key = [item.mask, m.customProgramCacheKey(), m.roughness, m.metalness, ...m.emissive.toArray(),
      m.emissiveIntensity, m.side, m.flatShading, m.userData.teamPaint].join(",");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const batches = [];
  for (const [key, group] of groups) {
    const geometry = models.mergeGeometries(group.map(item => {
      const mesh = item.node;
      const source = mesh.geometry;
      const g = new T.BufferGeometry();
      const count = source.attributes.position.count;
      for (const name of ["position", "normal"]) g.setAttribute(name, source.attributes[name]);
      g.setIndex(source.index ?? Array.from({ length: count }, (_, i) => i));
      let color = mesh.material.vertexColors && source.attributes.color;
      if (!color) {
        color = new T.BufferAttribute(new Float32Array(count * 3), 3);
        const c = mesh.material.userData.teamPaint ? new T.Color(0xffffff) : mesh.material.color;
        for (let i = 0; i < count; i++) color.setXYZ(i, c.r, c.g, c.b);
      }
      g.setAttribute("color", color);
      g.setAttribute("rigPart", new T.BufferAttribute(new Float32Array(count).fill(item.part), 1));
      return g;
    }));
    const original = group[0].node.material;
    const material = original.clone();
    material.userData.entrenched = entrenched;
    material.vertexColors = true;
    material.color.set(0xffffff);
    material.customProgramCacheKey = () => "clip:" + original.customProgramCacheKey.call(material);
    material.onBeforeCompile = function(shader) {
      original.onBeforeCompile.call(this, shader);
      shader.uniforms.posePalette = { value: texture };
      shader.vertexShader = shader.vertexShader.replace("void main() {", `
        uniform highp sampler2D posePalette;
        attribute float rigPart;
        mat4 readPose(ivec2 p) {
          return mat4(texelFetch(posePalette,p,0),
            texelFetch(posePalette,p+ivec2(1,0),0),
            texelFetch(posePalette,p+ivec2(2,0),0),
            texelFetch(posePalette,p+ivec2(3,0),0));
        }
        void main() {
          mat4 yawMatrix = instanceMatrix;
          ivec2 poseIndex = ivec2(int(rigPart)*4, int(yawMatrix[0].w));
          float poseAlpha = yawMatrix[1].w;
          yawMatrix[0].w = yawMatrix[1].w = 0.;
          mat4 posed = yawMatrix * (readPose(poseIndex)*(1.-poseAlpha)
                          + readPose(poseIndex+ivec2(0,1))*poseAlpha);
          #define instanceMatrix posed
      `);
    };
    const batch = new T.InstancedMesh(geometry, material, models.capacity);
    batch.count = 0;
    batch.visible = false;
    batch.frustumCulled = false;
    batch.mask = group[0].mask;
    // Parts with the same visibility mask also share the pose and roster.
    batch.streamOwner = batches.find(part => part.mask === batch.mask);
    if (batch.streamOwner) batch.instanceMatrix = batch.streamOwner.instanceMatrix;
    // Fixed colors live in the vertices. Three initializes every instance
    // multiplier to white on the first setColorAt, including unused rows.
    batch.fixedColor = !original.userData.teamPaint;
    batch.paint = batch.fixedColor ? material.color : original.color;
    batches.push(batch);
    models.scene.add(batch);
    models.batches.set(kind + ":clip:" + entrenched + ":" + key, batch);
  }
  return batches;
}
