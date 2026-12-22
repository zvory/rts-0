import { tankBelt } from "./kj_tank.js";
import { ModelAtlas } from "./model_atlas.js";
import { supportVertices } from "./model_outline.js";

const families = new Set(["tank", "scout_car", "command_car", "anti_tank_gun", "mortar_team", "artillery"]);

// The GPU reconstructs all 54 shoe transforms from one belt phase. These
// constants and the ground clearance match moveTracks in kj_tank.
export const tracksGLSL = `
  float radius = ${tankBelt.radius};
  float straight = ${tankBelt.straight};
  float pathLength = straight + radius * 3.14159265359;
  float d = mod(vehiclePose[0].w + float(gl_InstanceID % ${tankBelt.count}) * (2. * pathLength / ${tankBelt.count}.), 2. * pathLength);
  vehiclePose[0].w = 0.;
  float side = d < pathLength ? 1. : -1.;
  float u = mod(d, pathLength);
  float angle = max(0., u - straight) / radius;
  float c = cos(angle), s = sin(angle);
  float h = max(.084 * abs(c) + .065 * s, .481 + side * radius * c);
  float z = side * (min(u, straight) - straight * .5 + radius * s);
  vehiclePose *= mat4(1.,0.,0.,0., 0.,side*c,side*s,0., 0.,-side*s,side*c,0., 0.,h,z,1.);
`;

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
        ${tracks ? tracksGLSL : "vehiclePose[0].w = 0.;"}
    `);
  };
  return material;
}

function compile(atlas, stage) {
  const { T } = atlas;
  const joints = [];
  const groups = new Map();
  function visit(node, parent, excluded) {
    excluded ||= !!node.userData.excludeFromPicking;
    // Builders put geometry in the local space of a moving group. The
    // flash meshes have individual offsets, so preserve them as joints.
    let joint = parent;
    if (!node.isMesh || node.material.isMeshBasicMaterial) {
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
  visit(stage, null, false);

  const capacity = atlas.side ** 2;
  const stride = joints.length * 16;
  const data = new Float32Array(stride * capacity);
  const texture = new T.DataTexture(data, stride / 4, capacity, T.RGBAFormat, T.FloatType);
  const batches = [];
  for (const {source, tracks, geometries} of groups.values()) {
    const geometry = atlas.mergeGeometries(geometries);
    const material = paletteMaterial(source, texture, tracks);
    const copies = tracks ? tankBelt.count : 1;
    const mesh = new T.InstancedMesh(geometry, material, capacity * copies);
    mesh.frustumCulled = false;
    if (!source.isMeshBasicMaterial && !source.transparent) {
      mesh.castShadow = mesh.receiveShadow = true;
      // Directional light depth uses exactly the same palette lookup and
      // procedural tread transforms as the color pass.
      const depth = mesh.customDepthMaterial = new T.MeshDepthMaterial();
      depth.onBeforeCompile = material.onBeforeCompile;
      depth.customProgramCacheKey = material.customProgramCacheKey;
    }
    mesh.visible = false;
    if (!tracks) mesh.setColorAt(0, source.color);
    batches.push({mesh, source, copies});
    atlas.scene.add(mesh);
    for (const g of geometries) g.dispose();
  }
  return { joints, batches, texture, data, stride, count: 0 };
}

export class VehicleAtlas extends ModelAtlas {
  rigs = new Map();

  push(stage, kind, instance, entrenched = false, shadow = null) {
    if (!families.has(kind))
      return super.push(stage, kind, instance, entrenched, shadow);
    if (this.targets.length === this.side ** 2) this.renderPage();
    const tile = this.targets.length;
    const middle = (this.side - 1) / 2;
    const dx = (tile % this.side - middle) * this.span;
    const dz = (Math.floor(tile / this.side) - middle) * this.rowStep;
    this.targets.push(instance);
    this.outline.reset(false);
    if (shadow) shadow.groundScale = this.groundScale;
    let rig = this.rigs.get(kind);
    if (!rig) this.rigs.set(kind, rig = compile(this, stage));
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
      node.updateMatrix();
      const m = node.matrixWorld;
      if (parent) m.multiplyMatrices(parent.node.matrixWorld, node.matrix);
      else m.copy(node.matrix);
      for (const points of joint.support) this.outline.add(points, m);
      // Project into the independent terrain pass before adding tile offsets.
      if (shadow) for (const geometry of joint.casters) shadow.layer.addModelPart(geometry, m.elements, shadow);
      if (caster) {
        const j = offset + joint.index * 16;
        m.toArray(caster.palette, j);
        if (belt) caster.palette[j+3] = belt.travel;
      }
      m.toArray(data, i);
      data[i+12] = m.elements[12] + dx;
      data[i+14] = m.elements[14] + dz;
      if (belt) {
        data[i+3] = belt.travel;
        for (let b = 0; b < belt.count; ++b) {
          if (!shadow && !belt.boundary[b]) continue;
          belt.getMatrixAt(b, this.inner);
          const shoe = this.matrix.multiplyMatrices(m, this.inner);
          if (belt.boundary[b]) this.outline.add(joint.shoe, shoe);
          if (shadow) shadow.layer.addModelPart(belt.geometry, shoe.elements, shadow);
        }
      }
    }
    for (const { mesh, source } of rig.batches) if (mesh.instanceColor) mesh.setColorAt(row, source.color);
    instance.modelBounds = this.outline.bounds;
  }

  renderPage(final = false) {
    for (const rig of this.rigs.values()) {
      if (rig.count) rig.texture.needsUpdate = true;
      for (const { mesh, copies } of rig.batches) {
        mesh.visible = rig.count > 0;
        mesh.count = rig.count * copies;
        if (mesh.visible && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
    super.renderPage(final);
  }

  resetPage() {
    super.resetPage();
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
