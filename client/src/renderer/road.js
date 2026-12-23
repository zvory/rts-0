import { isRoadTerrain, PASSABLE } from "../protocol.js";
import { roadMarkingOrientation } from "./terrain_palette.js";
import { rasterTexture } from "./raster_primitives.js";

const VERTEX = `#version 300 es
precision highp float;
in vec2 aPosition;
uniform mat3 uProjectionMatrix,uWorldTransformMatrix,uTransformMatrix;
out vec2 vWorld;
void main(){
  vWorld=aPosition;
  gl_Position=vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(aPosition,1.)).xy,0.,1.);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vWorld;
out vec4 finalColor;
uniform sampler2D uRoad;
uniform sampler2D uLighting;
uniform float uTileSize;
uniform vec3 uTint;

float hash(vec2 p){
  vec3 v=fract(p.xyx*vec3(.1031,.1030,.0973));
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
void main(){
  vec2 p=floor(vWorld*.5)*2.+1.;
  vec2 tile=p/uTileSize;
  vec2 uv=tile/vec2(textureSize(uRoad,0));
  float coverage=texture(uRoad,uv).r;
  if(coverage<.01) discard;
  float grain=hash(p);
  float chips=noise(p/5.);
  float mottle=noise(p/36.);
  float edge=coverage+.23*(chips-.5)+.16*(grain-.5)+.34*(mottle-.5);
  float alpha=smoothstep(.08,.46,edge);
  float shoulder=(1.-smoothstep(.44,.78,edge))*(1.-smoothstep(.85,1.,coverage));

  // Broad, low-contrast facets keep the pavement quiet under moving units.
  // Fine grit belongs only to the verge and the broken paint.
  vec2 q=mat2(.94,.34,-.34,.94)*p/vec2(136.,92.);
  vec2 base=floor(q), f=fract(q);
  if(f.x+f.y>1.) {
    base+=1.;
    f-=1.;
  }
  vec2 stepDir=sign(f);
  float tone=mix(hash(base),hash(base+vec2(stepDir.x,0)),abs(f.x))
            +abs(f.y)*(hash(base+vec2(0,stepDir.y))-hash(base));
  vec3 asphalt=mix(vec3(55.,56.,55.),vec3(68.,69.,66.),tone);
  vec3 gravel=vec3(119.,105.,80.)+48.*(grain-.5)+35.*(chips-.5);
  gravel+=step(.91,grain)*29.;
  vec3 color=mix(asphalt,gravel,shoulder*.88);
  float axis=round(texelFetch(uRoad,ivec2(floor(tile)),0).g*255.);
  if(axis>0.){
    vec2 local=fract(tile)-.5;
    float across=axis==1.?local.y:local.x;
    float d=axis<3.?abs(across):abs(local.x+(axis==3.?-local.y:local.y))*.707;
    float paint=1.-smoothstep(.055,.093,d+.035*(grain-.5));
    color=mix(color,vec3(221.,179.,74.),paint*(.61+.33*chips)*smoothstep(.02,.14,grain));
    alpha=max(alpha,paint);
  }
  vec3 light=texture(uLighting,uv).rgb*(255./128.);
  finalColor=vec4(color/255.*light*uTint*alpha,alpha);
}`;

const axes = { horizontal: 1, vertical: 2, diagonalNwSe: 3, diagonalNeSw: 4 };

// Filter red for the verge, but read the paint orientation in green per tile.
export function roadField({ width, height, terrain, tileSize }) {
  const cells = new Uint8ClampedArray(width * height * 4);
  const visible = new Uint8Array(width * height);
  const positions = [];
  for (let i = 0; i < visible.length; i++) {
    cells[i * 4 + 3] = 255;
    if (!isRoadTerrain(terrain[i])) continue;
    const x = i % width;
    cells[i * 4] = 255;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const j = i + dy * width + dx;
      if (x + dx >= 0 && x + dx < width && PASSABLE[terrain[j]]) visible[j] = 1;
    }
    cells[i * 4 + 1] = axes[roadMarkingOrientation(terrain[i])] ?? 0;
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width;) {
    if (!visible[y * width + x]) { x++; continue; }
    const start = x;
    while (x < width && visible[y * width + x]) x++;
    const l = start * tileSize, r = x * tileSize, t = y * tileSize, b = t + tileSize;
    positions.push(l,t,r,t,r,b,l,t,r,b,l,b);
  }
  return { positions, cells };
}

export class RoadLayer {
  constructor(pixi, layer, map, tint, lighting) {
    const { positions, cells } = roadField(map);
    if (!positions.length) return;
    this.mask = rasterTexture(pixi, map.width, map.height, cells, "linear");
    this.lighting = rasterTexture(pixi, lighting?.width || 1, lighting?.height || 1,
      lighting?.pixels || new Uint8ClampedArray([128,128,128,255]), "linear");
    this.geometry = new pixi.Geometry({ attributes: { aPosition: {
      buffer: new Float32Array(positions), format: "float32x2",
    } } });
    this.uniforms = new pixi.UniformGroup({
      uTileSize: { value: map.tileSize, type: "f32" },
      uTint: { value: new Float32Array([((tint >> 16) & 255)/255, ((tint >> 8) & 255)/243, (tint & 255)/226]), type: "vec3<f32>" },
    });
    this.shader = pixi.Shader.from({
      gl: { vertex: VERTEX, fragment: FRAGMENT, name: "asphalt" },
      resources: { roadUniforms: this.uniforms, uRoad: this.mask.source, uLighting: this.lighting.source },
    });
    this.mesh = new pixi.Mesh({ geometry: this.geometry, shader: this.shader });
    layer.addChild(this.mesh);
  }
  destroy() {
    this.mesh?.parent?.removeChild(this.mesh);
    this.mesh?.destroy();
    this.geometry?.destroy(true);
    this.shader?.destroy();
    this.mask?.destroy(true);
    this.lighting?.destroy(true);
  }
}
export function destroyRoadLayer(renderer) {
  renderer._roadLayer?.destroy();
  renderer._roadLayer = null;
}
export function rebuildRoadLayer(renderer) {
  destroyRoadLayer(renderer);
  if (renderer._map) renderer._roadLayer = new RoadLayer(PIXI, renderer.layers.terrain,
    renderer._map.cliffGroundMap || renderer._map, renderer.world.tint, renderer._grassLightingField);
}
