import { fetchImageBitmap } from "./raster_primitives.js";

const LOAM_ASSET = "/assets/terrain/damp-loam.webp";
const LOAM_ASSET_ID = "cliff-loam";
const PERIOD = 512;

const vertex = `#version 300 es
precision highp float;
in vec2 aPosition;
uniform mat3 uProjectionMatrix,uWorldTransformMatrix,uTransformMatrix;
out vec2 vWorld;
void main() {
  vWorld = aPosition;
  gl_Position = vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(vWorld,1.)).xy,0.,1.);
}`;

const fragment = `#version 300 es
precision highp float;
in vec2 vWorld;
out vec4 finalColor;
uniform sampler2D uLoam,uField;
uniform vec2 uOrigin,uExtent;
uniform float uTileSize;
uniform vec3 uTint;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx)*.1031);
  q += dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}

float noise(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  f = f*f*(3.-2.*f);
  return mix(mix(hash(cell),hash(cell+vec2(1.,0.)),f.x),
    mix(hash(cell+vec2(0.,1.)),hash(cell+1.),f.x),f.y);
}

vec4 field(vec2 p) {
  return texture(uField,(p-uOrigin)/uExtent);
}

void main() {
  vec2 p = vWorld;
  vec2 loamUv = p/${PERIOD}.;
  // Compute mip gradients before branching on the per-pixel mask.
  vec2 loamDx = dFdx(loamUv), loamDy = dFdy(loamUv);
  vec2 tileCenter = (floor(p/uTileSize)+.5)*uTileSize;
  if (field(tileCenter).b < .5) discard;

  // Warp authored soil islands at more than one scale. Let bare ground
  // and surviving grass interleave at the ends of the fans.
  vec2 bend = 46.*(vec2(noise(p/57.+15.),noise(p/43.-12.))-.5)
    + 16.*(vec2(noise(p/17.+29.),noise(p/12.-20.))-.5);
  float paint = field(p + bend).r;
  float breakup = .41*(noise(p/12.+19.)-.5) + .25*(noise(p/4.1-20.)-.5);
  // The cliff mask's value at even an outside rock corner is at least
  // one quarter. Reserve full loam at the lip before the broken outer blend.
  float contact = smoothstep(.10,.23,field(p).a);
  float soil = max(contact,smoothstep(.26,.66,paint + breakup));

  // A jittered grid of small, matte stone fragments. The clustering field
  // trails off beyond the dirt edge so scree can land in the surrounding turf.
  const float spacing = 19.;
  vec2 cell = floor(p/spacing);
  float seed = hash(cell+23.);
  vec2 root = (cell + .25 + .50*vec2(hash(cell+79.),hash(cell-29.)))*spacing;
  float reach = field(root).g;
  float cluster = smoothstep(.32,.76,noise(root/46.+14.));
  float chance = reach * (.095 + .62 * cluster);
  vec4 chips = vec4(0.);
  if (seed < chance && reach > .13) {
    vec2 d = p - root;
    float turn = hash(cell+88.)*6.28318;
    mat2 spin = mat2(cos(turn),sin(turn),-sin(turn),cos(turn));
    vec2 axes = spin*d*vec2(1.,1.36);
    float angle = atan(axes.y,axes.x+.0001);
    float size = mix(1.05,4.1,pow(hash(cell-91.),2.1));
    float outline = .90 + .15*cos(3.*angle+seed*13.) + .10*cos(5.*angle+turn);
    float stone = 1.-smoothstep(size-.65,size+.26,length(axes)/outline);
    float shade = 1.-smoothstep(size*.48,size+1.2,length(spin*(d-vec2(.66,1.05))*vec2(1.,1.36)));
    vec3 pebble = mix(vec3(.47,.429,.336),vec3(.61,.575,.493),hash(cell-24.));
    pebble *= (1. + .19*clamp(-(d.x+d.y)/size,-1.,1.))*uTint;
    float shadow = shade * .36;
    chips = vec4(mix(vec3(.095,.079,.055)*shadow,pebble,stone),mix(shadow,1.,stone));
  }

  if (soil <= 0. && chips.a <= 0.) discard;
  vec3 loam = textureGrad(uLoam,loamUv,loamDx,loamDy).rgb*uTint;
  finalColor = vec4(chips.rgb + loam*soil*(1.-chips.a),chips.a+soil*(1.-chips.a));
}`;

function loadLoam(renderer) {
  if (renderer._cliffLoamTexture) return renderer._cliffLoamTexture;
  const promise = fetchImageBitmap(LOAM_ASSET).then(bitmap => {
    if (renderer._destroyed) {
      bitmap.close();
      return null;
    }
    let texture;
    try {
      texture = PIXI.Texture.from(bitmap);
      texture.source.addressMode = "repeat";
      texture.source.scaleMode = "linear";
      texture.source.autoGenerateMipmaps = true;
      texture.source.style.mipmapFilter = "linear";
      return { texture, destroy() { texture.destroy(true); bitmap.close(); } };
    } catch (error) {
      texture?.destroy(true);
      bitmap.close();
      throw error;
    }
  }).catch(error => {
    if (renderer._cliffLoamTexture === promise) renderer._cliffLoamTexture = null;
    throw error;
  });
  renderer._cliffLoamTexture = promise;
  return promise;
}

function createMesh(map, field, texture, tint) {
  const { tileSize } = map;
  const { left, top, cols, rows, pixels } = field;
  const x = left * tileSize, y = top * tileSize;
  const width = cols * tileSize, height = rows * tileSize;
  const r = x + width, b = y + height;
  const mask = new PIXI.BufferImageSource({
    resource: pixels, width: cols, height: rows, format: "rgba8unorm",
    alphaMode: "no-premultiply-alpha", scaleMode: "linear",
  });
  let geometry, shader, mesh;
  const destroy = () => {
    mesh?.destroy();
    shader?.destroy();
    geometry?.destroy(true);
    mask.destroy();
  };
  try {
    geometry = new PIXI.Geometry({attributes: {aPosition: {
      buffer: new Float32Array([x,y,r,y,r,b,x,y,r,b,x,b]), format: "float32x2",
    }}});
    const uniforms = new PIXI.UniformGroup({
      uOrigin: {value: new Float32Array([x,y]), type: "vec2<f32>"},
      uExtent: {value: new Float32Array([width,height]), type: "vec2<f32>"},
      uTileSize: {value: tileSize, type: "f32"},
      uTint: {value: new Float32Array([
        ((tint >> 16) & 255) / 255, ((tint >> 8) & 255) / 243, (tint & 255) / 226,
      ]), type: "vec3<f32>"},
    });
    shader = PIXI.Shader.from({
      gl: {vertex, fragment, name: "cliff-loam"},
      resources: {loamUniforms: uniforms, uField: mask, uLoam: texture.source},
    });
    mesh = new PIXI.Mesh({geometry, shader});
    return {mesh, uniforms, destroy};
  } catch (error) {
    destroy();
    throw error;
  }
}

/** Install below the cliff art so the terrain remains visible beneath its lip. */
export function addCliffLoam(renderer, map, field) {
  const container = new PIXI.Container();
  renderer.layers.terrain.addChild(container);
  let model;
  const slot = {destroy() {
    model?.destroy();
    container.parent?.removeChild(container);
    container.destroy();
  }};
  renderer._cliffLoam = slot;
  const load = loadLoam(renderer).then(asset => {
    if (!asset || renderer._cliffLoam !== slot) return true;
    model = createMesh(map, field, asset.texture, renderer.world.tint);
    slot.uniforms = model.uniforms;
    container.addChild(model.mesh);
    return true;
  });
  renderer._trackVisualAsset?.(LOAM_ASSET_ID, load);
}

export function destroyCliffLoam(renderer, { releaseTexture = false } = {}) {
  renderer._cliffLoam?.destroy();
  renderer._cliffLoam = null;
  renderer._assetReadiness?.delete(LOAM_ASSET_ID);
  if (releaseTexture) {
    renderer._cliffLoamTexture?.then(asset => asset?.destroy(), () => {});
    renderer._cliffLoamTexture = null;
  }
}
