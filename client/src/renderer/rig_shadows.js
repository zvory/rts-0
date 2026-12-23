import { tankShadowMesh } from "./tank_shadow_mesh.js";
import { tracksGLSL } from "./tank_tracks.js";

export function rigVertex(mode) {
  const clip = mode === "clip";
  return `
in vec2 aJoint;
in vec4 aGround;
out float vHeight;
uniform highp sampler2D uPalette;
${clip ? "in vec4 aInfo; in vec4 aM0; in vec4 aM1; in vec4 aM2; in vec4 aM3;" : ""}
mat4 pose(int row) {
  ivec2 v = ivec2(int(aJoint.x)*4, row);
  return mat4(texelFetch(uPalette,v,0), texelFetch(uPalette,v+ivec2(1,0),0),
    texelFetch(uPalette,v+ivec2(2,0),0), texelFetch(uPalette,v+ivec2(3,0),0));
}
`;
}

export function rigProject(mode, flash = false) {
  const clip = mode === "clip";
  return `
  ${clip ? `
    if ((int(aInfo.z) & int(aJoint.y)) == 0) {gl_Position = vec4(2.,2.,2.,1.); return;}
    mat4 posed = mat4(aM0,aM1,aM2,aM3) * (pose(int(aInfo.x)) * (1. - aInfo.y) + pose(int(aInfo.x)+1) * aInfo.y);
    vec3 pos = (posed * vec4(aCorner,1.)).xyz;
    pos.y -= aInfo.w;` : `
    mat4 vehiclePose = pose(${flash ? "int(aFlash.w)" : "gl_InstanceID"});
    if (vehiclePose[3].w == 0.) {gl_Position = vec4(2.,2.,2.,1.); return;}
    if (aJoint.y >= 0.) {
      ${tracksGLSL("aJoint.y")}
    }
    vec3 pos = (vehiclePose * vec4(aCorner,1.)).xyz;`}
  vec2 world = aGround.xy + pos.xz * aGround.zw;
  vHeight = pos.y * aGround.z;
  float worldHeight = terrainHeight(aGround.xy) + max(0.0, vHeight);
`;
}

// Compile once. Only the original shadow casters contribute to the mask.
function merge(rig) {
  const vertices = [], joints = [], indices = [];
  function append(source, joint, mask) {
    const pos = source.attributes.position;
    // Color seams and flat normals duplicate positions. The mask consumes
    // only vertex position, joint and visibility, so weld within this part.
    const seen = new Map();
    for (let n = 0; n < (source.index?.count ?? pos.count); n++) {
      const i = source.index?.array[n] ?? n;
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const key = [x,y,z].join(",");
      let v = seen.get(key);
      if (v === undefined) {
        v = vertices.length / 3;
        seen.set(key, v);
        vertices.push(x,y,z);
        joints.push(joint,mask);
      }
      indices.push(v);
    }
  }
  if (rig.parts) {
    for (const {node,part,mask} of rig.parts) if (node.castShadow) append(node.geometry,part,mask);
  } else if (rig.kind === "tank" && rig.joints.some(j => j.node.userData.shadowRole === "running")) {
    for (const {index, node} of rig.joints) {
      for (const g of tankShadowMesh(rig.T, node.userData.shadowRole)) {
        append(g,index,-1);
        g.dispose();
      }
    }
  } else {
    for (const {index,casters,belt} of rig.joints) {
      for (const geom of casters) append(geom,index,-1);
      if (belt) for (let i=0; i<belt.count; i++) append(belt.geometry,index,i);
    }
  }
  return { vertices: new Float32Array(vertices), joints: new Float32Array(joints), indices: new Uint32Array(indices) };
}

function create(layer, rig, container) {
  const P = layer.pixi;
  const clip = !!rig.parts;
  const capacity = clip ? 512 : 128;
  const stride = clip ? 24 : 4;
  const data = new Float32Array(capacity * stride);
  const palette = clip ? rig.texture.image.data : new Float32Array(rig.stride * capacity);
  const source = new P.BufferImageSource({
    resource: palette, width: rig.stride / 4, height: palette.length / rig.stride,
    format: "rgba32float", alphaMode: "no-premultiply-alpha", scaleMode: "nearest",
  });
  const shader = layer._createUnitShader(layer.terrainHeightTexture, clip ? "clip" : "rig", source);
  const {vertices,joints,indices} = merge(rig);
  const buffer = new P.Buffer({ data, usage: P.BufferUsage.VERTEX | P.BufferUsage.COPY_DST, shrinkToFit:false });
  const row = offset => ({ buffer, format:"float32x4", instance:true, stride:stride*4, offset:offset*4 });
  const geometry = new P.Geometry({
    attributes:{
      aCorner:{buffer:vertices,format:"float32x3"},
      aJoint:{buffer:joints,format:"float32x2"},
      aGround:row(0),
      ...(clip ? {aInfo:row(4),aM0:row(8),aM1:row(12),aM2:row(16),aM3:row(20)} : {}),
    },
    indexBuffer:indices,
  });
  const mesh = new P.Mesh({geometry,shader});
  container.addChild(mesh);
  return {capacity,stride,data,palette,source,shader,buffer,mesh,count:0,clip};
}

export function addRig(layer, rig, shadow, matrix, frame, weight, visible) {
  const batches = layer.modelBatches;
  let group = batches.rigs.get(rig);
  if (!group) batches.rigs.set(rig,group=[]);
  // Vehicle palette rows are addressed by gl_InstanceID within each draw.
  // Overflow starts a fresh palette. Infantry all read one immutable clip
  // texture per kind, so grow just the small per-soldier buffer instead.
  let index = 0;
  while (index < group.length && group[index].count === group[index].capacity && !group[index].clip) index++;
  let batch = group[index];
  if (!batch) {
    batch = create(layer, rig, batches.container);
    group.push(batch);
  } else if (batch.count === batch.capacity) {
    const data = new Float32Array(batch.data.length * 2);
    data.set(batch.data);
    batch.data = data;
    batch.capacity *= 2;
  }
  const start = batch.count++ * batch.stride, d=batch.data;
  d[start]=shadow.x;
  d[start+1]=shadow.y;
  d[start+2]=shadow.scale;
  d[start+3]=shadow.scale * shadow.groundScale;
  if (batch.clip) {
    d[start+4]=frame;
    d[start+5]=weight;
    d[start+6]=visible;
    d[start+7]=shadow.soil;
    matrix.toArray(d,start+8);
  }
  return batch;
}
