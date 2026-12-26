import { TERRAIN, isRoadTerrain } from "../protocol.js";
import { rasterTexture, fetchImageBitmap } from "./raster_primitives.js";

export function soilMaskPixels(map) {
  const pixels = new Uint8Array(map.width * map.height * 4);
  for (let i = 0; i < map.width * map.height; i++) {
    const code = map.terrain[i];
    // DIRT_C is the sandy surface.
    if (code === TERRAIN.GRASS || code === TERRAIN.DIRT_A || code === TERRAIN.DIRT_B) {
      pixels[i * 4] = 255;
    }
    if (isRoadTerrain(code)) pixels[i * 4 + 1] = 255;
    pixels[i * 4 + 3] = 255;
  }
  return pixels;
}

export function soilMask(pixi, map) {
  return rasterTexture(pixi, map.width, map.height, soilMaskPixels(map), "nearest");
}

// One texture per renderer, shared across map resets and perspective replacements.
export async function loadWetSoil(pixi) {
  const bitmap = await fetchImageBitmap("/assets/terrain/wet-soil.webp");
  let texture;
  const destroy = () => {
    texture?.destroy(true);
    bitmap.close();
  };
  try {
    texture = pixi.Texture.from(bitmap);
    texture.source.addressMode = "repeat";
    texture.source.scaleMode = "linear";
    texture.source.autoGenerateMipmaps = true;
    texture.source.style.mipmapFilter = "linear";
    return { texture, destroy };
  } catch (error) {
    destroy();
    throw error;
  }
}

const vertex = `#version 300 es
precision highp float;
in vec2 aPosition;
uniform mat3 uProjectionMatrix,uWorldTransformMatrix,uTransformMatrix;
uniform vec2 uOrigin;
uniform float uSize,uGutter;
out vec2 vWorld,vUv;
flat out float vDistanceBlend;
void main(){
  // Match grass_baked_carpet's camera zoom curve, independent of display density.
  float zoom=length((uWorldTransformMatrix*uTransformMatrix)[0].xy);
  vDistanceBlend=1.-smoothstep(log2(.42),log2(1.65),log2(zoom));
  vWorld=aPosition;
  vUv=(aPosition-uOrigin+uGutter)/(uSize+2.*uGutter);
  gl_Position=vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(aPosition,1.)).xy,0.,1.);
}`;

const fragment = `#version 300 es
precision highp float;
in vec2 vWorld,vUv;
flat in float vDistanceBlend;
uniform sampler2D uTrack,uSoil,uMud;
uniform vec2 uMap;
uniform float uSize,uGutter;
out vec4 finalColor;

float hash(vec2 p){
  vec3 q=fract(p.xyx*.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
vec2 contactUv;
float pressure(vec2 d,float level){
  return textureLod(uTrack,contactUv+d/(uSize+2.*uGutter),level).a;
}
void main(){
  vec4 original=texture(uTrack,vUv);
  // Use the same world-aligned pixel grid as the baked grass blades.
  vec2 p=floor(vWorld/1.25)*1.25;
  contactUv=vUv+(p-vWorld)/(uSize+2.*uGutter);
  // Derive filtering from the continuous surface, before quantization.
  vec2 span=vec2(length(dFdx(vWorld)),length(dFdy(vWorld)));
  float texel=max(.84,max(span.x,span.y));
  vec2 uv=p/210.;
  float smoothing=.77*vDistanceBlend;
  // Filter the material over a broader patch as the grass blades merge into turf.
  float footprint=exp2(smoothing*.82);
  vec2 dx=vec2(texel,0.)*(footprint/210.);
  vec2 dy=vec2(0.,texel)*(footprint/210.);
  vec2 terrain=texture(uSoil,vWorld/uMap).rg;
  if(terrain.g>.5){finalColor=vec4(0);return;}
  if(terrain.r<.5){finalColor=original;return;}
  original=textureLod(uTrack,contactUv,max(0.,log2(texel)));
  float bed=pressure(vec2(0),2.2);
  float broad=pressure(vec2(0),3.9);
  if(original.a+bed+broad<.002){finalColor=vec4(0);return;}

  // Let the shoulders of a rut follow torn sod while its center follows the tread.
  vec2 warp=vec2(noise(p/9.),noise(p/8.+33.))-.5;
  vec2 drift=vec2(noise(p/31.-17.),noise(p/29.+7.))-.5;
  vec2 shift=warp*4.+drift*6.;
  vec3 earth=textureGrad(uMud,uv+drift*.07,dx,dy).rgb;
  mat2 spin=mat2(.8,.6,-.6,.8);
  vec3 detail=textureGrad(uMud,spin*uv*1.83,spin*dx*1.83,spin*dy*1.83).rgb;
  vec3 loam=mix(earth,detail,.21+.33*noise(p/38.));
  float worn=pressure(shift,3.15);
  float fine=pressure(shift*.28,1.25);
  float center=original.a*.58+fine*.42;
  float traffic=.35*center+.31*bed+.49*worn+.39*broad;
  float fleck=(detail.g-.29)*1.35+(earth.g-.29)*.6;
  float torn=traffic*(1.+.55*warp.y+.52*drift.x+fleck);
  // At tactical zoom retain the continuous route and soften individual shoe marks.
  float lane=.51*bed+.57*worn+.46*broad;
  torn=mix(torn,lane*(1.+.36*drift.x+.19*warp.y),smoothing*.72);
  float fringe=smoothstep(.008,.39,torn);
  float alpha=.33*fringe+.65*smoothstep(.045,.65,torn);
  // Shallow contact shadows and a sun-facing lip. Keep the texture
  // continuous even where adjacent tank paths overlap.
  float ridge=clamp(worn-center,-.4,.38);
  float slope=pressure(vec2(1.4,1.7),1.2)-pressure(vec2(-1.4,-1.7),1.2);
  float compact=smoothstep(.4,1.16,traffic);
  vec3 clay=(loam-.29)*1.12+.29;
  clay*=vec3(1.01,1.04,.99)*(1.03+.16*drift.y+ridge*.48-.17*compact);
  clay+=slope*.077;
  // Thin wet patches in compressed soil follow the hollows of the material.
  float hollow=.49*noise(p/15.+3.)+.23*noise(p/4.6)+.28*(.77-detail.g);
  float pooled=smoothstep(.46,.70,hollow+.25*(center-.64)-.32*(earth.g-.28))
              *smoothstep(.52,1.29,traffic);
  float glint=smoothstep(.29,.54,earth.b);
  vec3 reflected=vec3(.263,.226,.191)+vec3(.08,.098,.127)*noise(p/vec2(14.,4.));
  reflected+=.43*(loam-.29)+glint*.19;
  clay=mix(clay,reflected,.73*pooled);
  clay+=vec3(.063,.079,.095)*glint*compact;
  clay-=.15*(original.a-fine);
  // Compress the wet highlights and keep the large-scale changes in moisture.
  vec3 body=mix(vec3(.418,.342,.216),vec3(.307,.247,.176),smoothstep(.09,1.13,lane));
  body+=.064*drift.y+.11*(broad-bed)+.39*(earth-.29);
  clay=mix(clay,body,smoothing*.87);
  vec3 color=mix(clay*vec3(.83,1.,.77),clay,fringe);
  finalColor=vec4(color*alpha,alpha)+original*(1.-alpha)*.50;
}`;

export function churnMesh(pixi, texture, { mask, mud, x, y, size, width, height, gutter }) {
  texture.source.autoGenerateMipmaps = true;
  texture.source.scaleMode = "linear";
  texture.source.style.mipmapFilter = "linear";
  const r = x + size, b = y + size;
  const geometry = new pixi.Geometry({ attributes: { aPosition: {
    buffer: new Float32Array([x,y,r,y,r,b,x,y,r,b,x,b]), format: "float32x2",
  } } });
  const uniforms = new pixi.UniformGroup({
    uOrigin: { value: new Float32Array([x,y]), type: "vec2<f32>" },
    uGutter: { value: gutter, type: "f32" },
    uSize: { value: size, type: "f32" },
    uMap: { value: new Float32Array([width,height]), type: "vec2<f32>" },
  });
  const shader = pixi.Shader.from({
    gl: { vertex, fragment, name: "churned-ground" },
    resources: { churnUniforms: uniforms, uTrack: texture.source, uSoil: mask.source, uMud: mud.source },
  });
  return new pixi.Mesh({ geometry, shader });
}
