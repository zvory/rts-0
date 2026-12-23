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
// Short, branching fractures along the nearest stress boundaries. Distort the
// cells and interrupt the lines so the surface never reads as paving stones.
float fractures(vec2 p,float distress,float chips){
  if(distress<.47) return 0.;
  vec2 q=(p+vec2(noise(p/18.),noise(p/13.+17.))*11.+(chips-.5)*5.)/63.;
  vec2 nearest=vec2(9.);
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 i=floor(q)+vec2(x,y);
    vec2 delta=i+.15+.7*vec2(hash(i),hash(i+37.))-q;
    float d=dot(delta,delta);
    nearest=vec2(min(nearest.x,d),min(nearest.y,max(nearest.x,d)));
  }
  float split=sqrt(nearest.y)-sqrt(nearest.x);
  return (1.-smoothstep(.008,.056,split))*smoothstep(.47,.74,distress);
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

  // Dust settles in broken areas. Exposed aggregate is concentrated there
  // so intact stretches have only a faint tooth at gameplay zoom.
  float age=noise(p/109.);
  float scuff=noise(p/15.+31.);
  float distress=.53*age+.32*mottle+.15*scuff;
  float worn=smoothstep(.5,.79,distress+.12*(chips-.5));
  float shade=59.+12.*(age-.5)+9.*(mottle-.5)+7.*(scuff-.5);
  vec3 asphalt=vec3(shade+2.,shade+1.,shade-2.)+worn*vec3(21.,17.,11.);
  asphalt+=(grain-.5)*(4.+10.*worn)+(chips-.5)*6.;
  float crack=fractures(p,distress,chips);
  asphalt*=1.-crack*.48;

  // Ragged-edged tar repairs cover older cracks and occasionally cut the stripe.
  vec2 grid=mat2(.98,.2,-.2,.98)*p/163.;
  vec2 block=floor(grid);
  vec2 center=.5+.31*(vec2(hash(block),hash(block+13.))-.5);
  vec2 offset=abs(fract(grid)-center);
  vec2 extent=vec2(.09,.08)+vec2(hash(block+52.),hash(block+71.))*.15;
  vec2 margin=offset-extent;
  float rim=max(max(margin.x,margin.y),.7*(margin.x+margin.y)+.025)
           +.085*(scuff-.5)+.05*(chips-.5)+.022*(grain-.5);
  float repair=step(.62,hash(block+6.))*(1.-smoothstep(-.012,.012,rim));
  asphalt=mix(asphalt,vec3(45.,45.,42.)+8.*chips+6.*(grain-.5),repair);
  vec3 gravel=vec3(119.,105.,80.)+48.*(grain-.5)+35.*(chips-.5);
  gravel+=step(.91,grain)*29.;
  vec3 color=mix(asphalt,gravel,shoulder*.88);
  float axis=round(texelFetch(uRoad,ivec2(floor(tile)),0).g*255.);
  if(axis>0.){
    vec2 local=fract(tile)-.5;
    float across=axis==1.?local.y:local.x;
    float d=axis<3.?abs(across):abs(local.x+(axis==3.?-local.y:local.y))*.707;
    float paint=1.-smoothstep(.055,.093,d+.035*(grain-.5));
    color=mix(color,vec3(221.,179.,74.),paint*(1.-repair)*(1.-.65*crack)*(.61+.33*chips)*smoothstep(.02,.14,grain));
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
