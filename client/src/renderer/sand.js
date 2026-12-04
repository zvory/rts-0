// Ground-surface gusts adapt panning UV/noise from Epic Moving UVs:
// https://dev.epicgames.com/documentation/fortnite/create-moving-uvs-in-unreal-editor-for-fortnite
// Original material/art; broad fronts selected in local visual review.
import { GRASS_LIGHTING_GLSL } from "./grass_lighting.js";
import { createWorkerSafeCanvas } from "./raster_primitives.js";
import { TERRAIN } from "../protocol.js";
const VERTEX=`#version 300 es
precision highp float;
in vec2 aPosition;
uniform mat3 uProjectionMatrix,uWorldTransformMatrix,uTransformMatrix;
out vec2 vWorld;
void main(){vWorld=aPosition;gl_Position=vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(aPosition,1.)).xy,0.,1.);}`;
const FRAGMENT=`#version 300 es
precision highp float;
in vec2 vWorld;
out vec4 finalColor;
uniform float uTime;
uniform vec2 uMapSize;
uniform float uTileSize;
uniform vec3 uTint;
uniform sampler2D uMask;
uniform sampler2D uLighting;
${GRASS_LIGHTING_GLSL}
float blade(vec2 p,vec2 root,float h,float bend){
float t=clamp((root.y-p.y)/h,0.,1.);
return (1.-smoothstep(.25,.8,abs(p.x-root.x-bend*t*t)))*step(root.y-h,p.y)*step(p.y,root.y);
}
void main(){
vec2 p=floor(vWorld/1.1)*1.1;
// Feather only genuine material boundaries, never internal tile seams.
vec2 tile=floor(p/uTileSize), local=p-tile*uTileSize;
vec2 uv=(tile+.5)/uMapSize;
float edge=uTileSize;
if(texture(uMask,uv-vec2(1.,0.)/uMapSize).r<.5)edge=min(edge,local.x);
if(texture(uMask,uv+vec2(1.,0.)/uMapSize).r<.5)edge=min(edge,uTileSize-local.x);
if(texture(uMask,uv-vec2(0.,1.)/uMapSize).r<.5)edge=min(edge,local.y);
if(texture(uMask,uv+vec2(0.,1.)/uMapSize).r<.5)edge=min(edge,uTileSize-local.y);
float alpha=smoothstep(0.,6.,edge);
float broad=noise(p/145.)*.65+noise(p/35.)*.35;
float grit=hash(floor(p/1.6));
vec3 color=vec3(.765,.655,.425)+(broad-.5)*.035;
color+=(grit-.5)*.029;
// Small asymmetric grit shapes. Their placement cells never become visible slabs.
vec2 cell=floor(p/33.);
for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
vec2 id=cell+vec2(float(x),float(y));
float r=hash(id+27.);
vec2 root=(id+vec2(hash(id),hash(id+71.))*.72+.14)*33.;
if(r>.56 && noise(root/95.)>.49){
float radius=.75+hash(id+17.)*1.7;
float angle=r*6.283;
vec2 offset=p-root;
vec2 q=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*offset*vec2(1.,1.15+hash(id+83.)*.5);
float polar=atan(q.y,q.x);
float irregular=.82+.13*sin(polar*3.+r*17.)+.07*sin(polar*5.-r*11.);
float shadow=(1.-smoothstep(radius*.4,radius+2.,length(q-vec2(1.5,2.))))*.22;
color*=1.-shadow;
float stone=1.-smoothstep(radius-.45,radius+.4,length(q)/irregular);
vec3 rock=mix(vec3(.66,.615,.47),vec3(.88,.825,.665),r);
rock+=clamp(-(q.x+q.y)/6.,-.08,.10);
color=mix(color,rock,stone);
}
// Rare bunches of dry bent stalks: a few per screen, rather than grass everywhere.
if(r<.065 && noise(root/105.+14.)>.53){
float h=4.+hash(id+18.)*3.;
float bend=sin(uTime*1.5+root.x*.025+root.y*.012)*1.1;
float tuft=blade(p,root,h,bend);
tuft=max(tuft,blade(p,root+vec2(-3.,1.),h*.64,bend-2.5));
tuft=max(tuft,blade(p,root+vec2(3.,1.),h*.69,bend+2.7));
tuft=max(tuft,blade(p,root+vec2(-1.8,0.),h*.75,bend-2.2));
tuft=max(tuft,blade(p,root+vec2(1.6,0.),h*.8,bend+2.0));
float base=(1.-smoothstep(1.,5.,length((p-root)*vec2(.7,1.5))))*.17;
color*=1.-base;
color=mix(color,vec3(.49,.505,.375),tuft*.9);
}
}
// Low-opacity horizontal grit follows the wind above otherwise static ground.
vec2 flow=vec2(p.x-uTime*29.,p.y-uTime*5.);
float veil=smoothstep(.63,.84,noise(flow/vec2(92.,22.)))*.025;
color=mix(color,vec3(.86,.76,.54),veil);
float cloud=smoothstep(.36,.68,noise(p/250.+vec2(-uTime*.028,uTime*.009)));
color*=mix(.965,1.02,cloud);
color*=1.+windLight(p)*.07;
// Epic Moving UVs-inspired panning noise; dust is independent of fixed ground.
// A broad curved front crosses in three seconds and leaves a clear interval.
// One front every twenty seconds at any fixed point. The front retains
// the reviewed speed/width and wraps outside the whole map, not a demo patch.
float cycle=mod(uTime,20.);
float period=20.*450.;
float curve=(noise(vec2(p.y/210.,7.))-.5)*120.;
float distanceToFront=mod(p.x-cycle*450.+curve+period*.5,period)-period*.5;
float front=exp(-pow(distanceToFront/145.,2.));
float gate=1.;
vec2 dustUv=vec2(p.x-uTime*150.,p.y-uTime*19.);
float broadDust=noise(dustUv/vec2(135.,34.));
float fineDust=noise((dustUv+vec2(uTime*35.,0.))/vec2(45.,9.));
float veilDust=front*gate*(.11+.18*smoothstep(.25,.78,broadDust*.72+fineDust*.28));
color=mix(color,vec3(.94,.80,.51),veilDust);
// Sparse low grains inside the passing front, stretched by the prevailing breeze.
vec2 gp=vec2(p.x-uTime*240.,p.y-uTime*30.);
vec2 gi=floor(gp/vec2(31.,20.));vec2 gf=fract(gp/vec2(31.,20.));
float grainDust=step(.82,hash(gi))*exp(-pow((gf.x-.5)*6.,2.)-pow((gf.y-.5)*24.,2.));
color+=vec3(.16,.13,.07)*grainDust*front*gate;
color*=texture(uLighting,p/(uMapSize*uTileSize)).rgb*(255./128.);
finalColor=vec4(color*uTint*alpha,alpha);
}`;
/** Warm sandy soil on DIRT_C; authored map geometry and simulation stay unchanged. */
export class SandLayer {
  constructor(pixi, layer, map, tint, lighting) {
    const positions = sandPositions(map);
    if (!positions.length) return;
    this.mask = rasterTexture(pixi, map.width, map.height, maskPixels(map), "nearest");
    this.lighting = rasterTexture(pixi, lighting?.width || 1, lighting?.height || 1,
      lighting?.pixels || new Uint8ClampedArray([128,128,128,255]), "linear");
    this.geometry = new pixi.Geometry({ attributes: { aPosition: {
      buffer: new Float32Array(positions), format: "float32x2",
    } } });
    this.uniforms = new pixi.UniformGroup({
      uTime: { value: 0, type: "f32" },
      uMapSize: { value: new Float32Array([map.width, map.height]), type: "vec2<f32>" },
      uTileSize: { value: map.tileSize, type: "f32" },
      uTint: { value: new Float32Array([((tint >> 16) & 255)/255, ((tint >> 8) & 255)/243, (tint & 255)/226]), type: "vec3<f32>" },
    });
    this.shader = pixi.Shader.from({
      gl: { vertex: VERTEX, fragment: FRAGMENT, name: "sandy-soil" },
      resources: { sandUniforms: this.uniforms, uMask: this.mask.source, uLighting: this.lighting.source },
    });
    this.mesh = new pixi.Mesh({ geometry: this.geometry, shader: this.shader });
    layer.addChild(this.mesh);
  }
  update(nowMs) { if (this.uniforms) this.uniforms.uniforms.uTime = nowMs / 1000; }
  destroy() {
    this.mesh?.parent?.removeChild(this.mesh);
    this.mesh?.destroy();
    this.geometry?.destroy(true);
    this.shader?.destroy();
    this.mask?.destroy(true);
    this.lighting?.destroy(true);
  }
}

// Merge adjacent sand tiles into row runs; other terrain never receives this material.
export function sandPositions(map) {
  const positions = [], ts = map.tileSize;
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width;) {
      if (map.terrain[y * map.width + x] !== TERRAIN.DIRT_C) { x++; continue; }
      const start = x;
      while (x < map.width && map.terrain[y * map.width + x] === TERRAIN.DIRT_C) x++;
      const l = start * ts, r = x * ts, t = y * ts, b = t + ts;
      positions.push(l,t,r,t,r,b,l,t,r,b,l,b);
    }
  }
  return positions;
}
function maskPixels(map) {
  const pixels = new Uint8ClampedArray(map.width * map.height * 4);
  for (let i = 0; i < map.width * map.height; i++) {
    const v = map.terrain[i] === TERRAIN.DIRT_C ? 255 : 0;
    pixels.set([v,v,v,255], i * 4);
  }
  return pixels;
}
function rasterTexture(pixi, width, height, pixels, scaleMode) {
  const canvas = createWorkerSafeCanvas(width, height), ctx = canvas.getContext("2d");
  const data = ctx.createImageData(width, height);
  data.data.set(pixels);
  ctx.putImageData(data, 0, 0);
  const texture = pixi.Texture.from(canvas);
  texture.source.scaleMode = scaleMode;
  return texture;
}
export function destroySandLayer(renderer) {
  renderer._sandLayer?.destroy();
  renderer._sandLayer = null;
}
export function rebuildSandLayer(renderer) {
  destroySandLayer(renderer);
  if (renderer._map) renderer._sandLayer = new SandLayer(PIXI, renderer.layers.terrain,
    renderer._map.cliffGroundMap || renderer._map, renderer.world.tint, renderer._grassLightingField);
}
