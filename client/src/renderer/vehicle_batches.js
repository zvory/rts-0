import { isExtractorKind } from "./entity_state.js";
import { changed, heightFor, writeColor } from "./resident_stream.js";
import { tankBelt, tracksGLSL } from "./tank_tracks.js";
import { ModelBatches } from "./model_batches.js";
import { supportVertices } from "./model_outline.js";

const families = new Set(["tank", "scout_car", "command_car", "anti_tank_gun", "mortar_team", "artillery"]);

function paletteMaterial(source, texture, tracks) {
  const material = source.clone();
  material.color.set(0xffffff);
  material.customProgramCacheKey = () => tracks ? "vehicleTrack" : "vehiclePart";
  material.onBeforeCompile = shader => {
    shader.uniforms.vehiclePalette = { value: texture };
    shader.vertexShader = shader.vertexShader.replace("void main() {", `
      uniform highp sampler2D vehiclePalette;
      attribute float jointIndex;
      #define instanceMatrix vehiclePose
      void main() {
        ivec2 v = ivec2(int(jointIndex)*4, gl_InstanceID / ${tracks ? tankBelt.count : 1});
        mat4 vehiclePose = mat4(texelFetch(vehiclePalette,v,0),
          texelFetch(vehiclePalette,v+ivec2(1,0),0),
          texelFetch(vehiclePalette,v+ivec2(2,0),0),
          texelFetch(vehiclePalette,v+ivec2(3,0),0));
        if (vehiclePose[3].w == 0.) { gl_Position = vec4(2.,2.,2.,1.); return; }
        ${tracks ? tracksGLSL(`float(gl_InstanceID % ${tankBelt.count})`) : "vehiclePose[0].w = 0.;"}
    `);
  };
  return material;
}

function compile(group, stage, projectedCasters, extractor) {
  const { T } = group;
  const joints = [];
  const groups = new Map();
  function visit(node, parent, excluded) {
    excluded ||= !!node.userData.excludeFromPicking;
    // Vehicle parts inherit their group transform except for muzzle flashes.
    // Extractors animate individual meshes too (flecks, cables and pistons).
    let joint = parent;
    if (!node.isMesh || node.material.isMeshBasicMaterial || (extractor && !node.userData.extractorPivot)) {
      joint = { node, parent, index: joints.length, support: [], casters: [] };
      joints.push(joint);
    }
    if (node.isMesh) {
      if (node.castShadow && !node.isInstancedMesh) joint.casters.push(node.geometry);
      const geom = node.geometry.clone();
      const n = geom.attributes.position.count;
      geom.setAttribute("jointIndex", new T.BufferAttribute(new Float32Array(n).fill(joint.index), 1));
      const key = node.isInstancedMesh ? node : node.material;
      if (!groups.has(key)) groups.set(key, { source: node.material, tracks: node.isInstancedMesh, geometries: [] });
      groups.get(key).geometries.push(geom);
      if (!excluded && !node.material.isMeshBasicMaterial) {
        const points = supportVertices(geom);
        if (node.isInstancedMesh) {
          joint.belt = node;
          joint.shoe = points;
        } else joint.support.push(points);
      }
    }
    for (const child of node.children) visit(child, joint, excluded);
  }
  visit(stage, null, extractor); // Buildings use footprint picking.

  return createRig(group, joints, groups, projectedCasters);
}

// Each hidden building still casts into the page's directional depth map.
// Merge by face culling, retaining every original position, triangle and
// instance transform. The color camera excludes layer 1.
// This requires ordinary opaque depth materials. Cutouts, displacement or a
// custom shadowSide would need their own depth path before joining this batch.
function hiddenBuilding(group, stage) {
  const { T } = group;
  const joints = [], groups = new Map();
  function visit(node, parent) {
    if (node.isMesh && !node.castShadow && !node.children.length) return;
    // Combined opaque siblings have the same parent transform and visibility.
    let joint = node.userData.buildingPivot && parent?.pivot;
    if (!joint) {
      joint = { node, parent, index: joints.length };
      joints.push(joint);
      if (node.userData.buildingPivot && parent) parent.pivot = joint;
    }
    if (node.isMesh && node.castShadow) {
      const source = node.material;
      let draw = groups.get(source.side);
      if (!draw) groups.set(source.side, draw = { source, geometries: [], tracks: false });
      const copies = node.isInstancedMesh ? node.count : 1;
      for (let i = 0; i < copies; ++i) {
        let index = joint.index;
        if (node.isInstancedMesh) {
          index = joints.length;
          joints.push({ node, parent: joint, index, copy: i });
        }
        const geometry = new T.BufferGeometry();
        const position = node.geometry.attributes.position;
        geometry.setAttribute("position", position);
        geometry.setAttribute("jointIndex", new T.BufferAttribute(new Float32Array(position.count).fill(index), 1));
        geometry.setIndex(node.geometry.index ?? Array.from({ length: position.count }, (_, j) => j));
        draw.geometries.push(geometry);
      }
    }
    for (const child of node.children) visit(child, joint);
  }
  visit(stage, null);
  return createRig(group, joints, groups, null, true);
}

function createRig(group, joints, groups, projectedCasters, shadowOnly = false) {
  const { T } = group;
  const capacity = group.capacity;
  const stride = joints.length * 16;
  const data = new Float32Array(stride * capacity);
  const texture = new T.DataTexture(data, stride / 4, capacity, T.RGBAFormat, T.FloatType);
  const batches = [];
  for (const {source, tracks, geometries} of groups.values()) {
    const geometry = group.mergeGeometries(geometries);
    const material = paletteMaterial(source, texture, tracks);
    const copies = tracks ? tankBelt.count : 1;
    const mesh = new T.InstancedMesh(geometry, material, capacity * copies);
    // All materials on this rig have the same roster. Tracks require a
    // different attribute divisor for the repeated tread instances.
    mesh.streamOwner = batches.find(part => part.copies === copies)?.mesh;
    mesh.frustumCulled = false;
    if (!source.isMeshBasicMaterial && !source.transparent) {
      mesh.castShadow = mesh.receiveShadow = true;
      // Directional light depth uses exactly the same palette lookup and
      // procedural tread transforms as the color pass.
      const depth = mesh.customDepthMaterial = new T.MeshDepthMaterial();
      depth.onBeforeCompile = material.onBeforeCompile;
      depth.customProgramCacheKey = material.customProgramCacheKey;
    }
    mesh.fixedMatrix = true; // The palette supplies every pose, including the tracks.
    mesh.count = 0;
    mesh.visible = false;
    if (shadowOnly) {
      mesh.layers.set(1);
      mesh.shadowOnly = true;
    } else if (!tracks) mesh.setColorAt(0, source.color);
    batches.push({mesh, source, copies});
    group.scene.add(mesh);
    for (const g of geometries) g.dispose();
  }
  return { projectedCasters, joints, batches, texture, data, stride, count: 0, shadowOnly };
}

export class VehicleBatches extends ModelBatches {
  rigs = new Map();

  pushBuildingDepth(stage, instance) {
    const separation = this.begin(instance, false, null, null);
    const key = instance.model.root;
    let rig = this.rigs.get(key);
    if (!rig) this.rigs.set(key, rig = hiddenBuilding(this, stage));
    this.pushRig(rig, instance, separation, null);
  }

  push(stage, kind, instance, entrenched = false, shadow = null, pose) {
    const extractor = isExtractorKind(kind);
    if (!extractor && !families.has(kind))
      return super.push(stage, kind, instance, entrenched, shadow, pose);
    const separation = this.begin(instance, entrenched, pose, shadow);
    let rig = this.rigs.get(kind);
    if (!rig) this.rigs.set(kind, rig = compile(this, stage, instance.model.projectedCasters, extractor));
    this.pushRig(rig, instance, separation, shadow);
  }

  pushRig(rig, instance, separation, shadow) {
    const caster = shadow?.layer.addRig?.(rig, shadow);
    const offset = caster && (caster.count-1) * rig.stride;
    if (caster) shadow = null;
    const row = rig.count++;
    const { data, stride } = rig;
    for (const joint of rig.joints) {
      const { node, parent, belt } = joint;
      const i = stride * row + joint.index * 16;
      joint.visible = node.visible && (!parent || parent.visible);
      if (!joint.visible) {
        data[i+15] = 0;
        if (caster) caster.palette[offset + joint.index*16 + 15] = 0;
        continue;
      }
      let m = node.matrixWorld;
      if (joint.copy !== undefined) {
        node.getMatrixAt(joint.copy, this.inner);
        m = this.matrix.multiplyMatrices(m, this.inner);
      } else {
        if (!rig.shadowOnly || node.matrixAutoUpdate) node.updateMatrix();
        if (parent) m.multiplyMatrices(parent.node.matrixWorld, node.matrix);
        else m.copy(node.matrix);
      }
      if (this.outline.sampling) for (const points of joint.support) this.outline.add(points, m);
      // Project into the independent terrain pass before adding directional light offsets.
      if (shadow) for (const geometry of joint.casters) shadow.layer.addModelPart(geometry, m.elements, shadow);
      if (caster) {
        const j = offset + joint.index * 16;
        m.toArray(caster.palette, j);
      }
      m.toArray(data, i);
      if (separation) {
        data[i+12] = m.elements[12] + separation[0];
        data[i+14] = m.elements[14] + separation[1];
      }
      if (belt) {
        data[i+3] = belt.travel;
        if (!shadow && !this.outline.sampling) continue;
        for (let b = 0; b < belt.count; ++b) {
          if (!shadow && !belt.boundary[b]) continue;
          belt.getMatrixAt(b, this.inner);
          const shoe = this.matrix.multiplyMatrices(m, this.inner);
          if (this.outline.sampling && belt.boundary[b]) this.outline.add(joint.shoe, shoe);
          if (shadow) shadow.layer.addModelPart(belt.geometry, shoe.elements, shadow);
        }
      }
    }
    for (const { mesh, source, copies } of rig.batches) {
      mesh.count += copies;
      this.register(mesh, row, copies);
      if (mesh.instanceColor) writeColor(mesh.instanceColor.array, row, source.color);
    }
    instance.modelBounds = this.outline.bounds;
  }

  prepareBatches() {
    for (const rig of this.rigs.values()) {
      if (rig.count) {
        const resized = !rig.rows || rig.count > rig.rows;
        if (resized) {
          if (rig.rows) rig.texture.dispose();
          rig.rows = heightFor(rig.count, this.capacity);
          rig.texture.image.height = rig.rows;
        }
        if (changed(rig, rig.data, rig.stride * rig.count) || resized) rig.texture.needsUpdate = true;
      }
    }
    return super.prepareBatches();
  }

  reset() {
    super.reset();
    for (const rig of this.rigs.values()) rig.count = 0;
  }

  destroy() {
    for (const rig of this.rigs.values()) {
      rig.texture.dispose();
      for (const { mesh } of rig.batches) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.material.dispose();
        mesh.customDepthMaterial?.dispose();
        mesh.dispose();
      }
    }
    this.rigs.clear();
    super.destroy();
  }
}
