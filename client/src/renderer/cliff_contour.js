import { buildCliffLandform, CLIFF_FIELD_STEP } from './cliff_field.js';
import { shadowSunModel } from './unified_gpu_shadows.js';
import { rebuildCliffReviewGrid } from './cliff_review_grid.js';

const VERTEX=`#version 300 es
precision highp float;
in vec2 aPosition;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
out vec2 vWorld;
void main(){
 vWorld=aPosition;
 gl_Position=vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(aPosition,1.)).xy,0.,1.);
}`;

const FRAGMENT=`#version 300 es
precision highp float;
in vec2 vWorld;
out vec4 finalColor;
uniform sampler2D uHeightField;
uniform vec2 uFieldSize;
uniform vec3 uSun;
uniform vec3 uTint;
const float FIELD_STEP=${CLIFF_FIELD_STEP}.;
const float VIEW_SLOPE=1.22077459;
float hash(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);}
vec4 field(vec2 p){return texture(uHeightField,(p/FIELD_STEP+.5)/uFieldSize);}
float heightAt(vec2 p){vec2 h=field(p).rg;return dot(h,vec2(65280.,255.))*(80./65535.);}
float depthAt(vec2 p){return field(p).b*.6-.2;}
vec2 warp(float x,float z){float env=sin(3.14159265*clamp(z/77.,0.,1.));return vec2((noise(vec2(x/47.+31.,z/19.))-.5)*11.,(noise(vec2(x/31.,z/15.+9.))-.5)*25.+(noise(vec2(x/11.,z/6.))-.5)*4.)*env;}
float density(vec2 p,float z){return heightAt(p+warp(p.x,z))-z;}
void main(){
 vec2 p=vWorld;
 float outputDepth=depthAt(p);
 if(outputDepth<-.10)discard;
 float z=76.,stepZ=76./32.;bool hit=false;
 vec2 sampleP=p;
 for(int i=0;i<32;i++){
  z=76.-float(i)*stepZ;sampleP=p+vec2(0.,z*VIEW_SLOPE);
  if(density(sampleP,z)>=0.){hit=true;break;}
 }
 if(!hit){float alpha=clamp((outputDepth+.15)*3.,0.,1.)*.38;vec3 dust=(vec3(111,92,64)+noise(p*.23)*15.)/255.;finalColor=vec4(dust*uTint*alpha,alpha);return;}
 float lo=z,hi=z+stepZ;
 for(int i=0;i<4;i++){float mid=(lo+hi)*.5;if(density(p+vec2(0.,mid*VIEW_SLOPE),mid)>=0.)lo=mid;else hi=mid;}
 z=(lo+hi)*.5;sampleP=p+vec2(0.,z*VIEW_SLOPE);
 vec2 q=sampleP+warp(p.x,z);
 vec4 surface=field(q);float peak=surface.a*80.,depth=surface.b*.6-.2;
 float top=smoothstep(peak-8.,peak-1.,z)*smoothstep(.08,.18,depth)*smoothstep(.04,.14,outputDepth);
 float dx=(density(sampleP+vec2(2,0),z)-density(sampleP-vec2(2,0),z))*.25;
 float dy=(density(sampleP+vec2(0,2),z)-density(sampleP-vec2(0,2),z))*.25;
 float dz=(density(sampleP,z+1.5)-density(sampleP,z-1.5))/3.;
 vec3 normal=normalize(-vec3(dx,dy,dz));
 float light=clamp(dot(normal,normalize(vec3(uSun.xy,uSun.z))),0.,1.);
 float broad=noise(vec2(p.x*.026,z*.026))*2.-1.;
 float grain=noise(vec2(p.x+sampleP.y*.13,z+sampleP.y*.19)*.74)*2.-1.;
 float strata=(z+p.x*.018+broad*2.3)/7.3;
 float bed=1.-smoothstep(.025,.13,abs(fract(strata)-.16));
 float joint=pow(1.-abs(noise(vec2(p.x*.065,z*.1))*2.-1.),16.);
 float value=(.61+light*.69)*(1.+broad*.17+grain*.11-joint*.29-bed*.13);
 value*=.83+.17*smoothstep(0.,15.,z);
 vec3 rock=vec3(137.+broad*8.,129.+broad*4.,111.-broad*3.)*value;
 float topNoise=noise(q*.035)*2.-1.,fine=noise(q*.77)*2.-1.;
 vec3 cap=vec3(49,39,28)*(.77+light*.38)*(1.+topNoise*.27+fine*.16);
 vec3 color=mix(rock,cap,top)/255.;
 float alpha=smoothstep(0.,7.,z);
 finalColor=vec4(color*uTint*alpha,alpha);
}`;

export function rebuildCliffs(renderer,map){
 const started=performance.now();
 renderer._cliffs?.destroy();renderer._cliffs=null;
 renderer._cliffReviewGrid?.destroy();renderer._cliffReviewGrid=null;
 if(!map)return;
 map.visualCliffHeight=null;
 if(!map.terrain.some(code=>code===1)){rebuildCliffReviewGrid(renderer,map);return;}
 const fieldStarted=performance.now(),field=buildCliffLandform(map),fieldMs=performance.now()-fieldStarted;
 map.visualCliffHeight={width:field.w,height:field.h,step:CLIFF_FIELD_STEP,data:field.heightData};
 const pixels=new Uint8ClampedArray(field.w*field.h*4);
 for(let i=0;i<field.heightData.length;i++){
  const height=Math.max(0,Math.min(65535,Math.round(field.heightData[i]/80*65535)));
  pixels[i*4]=height>>>8;pixels[i*4+1]=height&255;
  pixels[i*4+2]=Math.max(0,Math.min(255,Math.round((field.depthData[i]+.2)/.6*255)));
  pixels[i*4+3]=Math.max(0,Math.min(255,Math.round(field.peakData[i]/80*255)));
 }
 let texture=null,shader=null;
 let texturePixels=0,rockTiles=0;
 const ts=map.tileSize,chunks=new Map();
 try {
 texture=new PIXI.Texture({source:new PIXI.BufferImageSource({resource:new Uint8Array(pixels.buffer),width:field.w,height:field.h,format:'rgba8unorm',alphaMode:'no-premultiply-alpha',scaleMode:'linear'})});
 for(let y=0;y<map.height;y++)for(let x=0;x<map.width;x++)if(map.terrain[y*map.width+x]===1){
  const key=`${Math.floor(x/16)},${Math.floor(y/16)}`;
  if(!chunks.has(key))chunks.set(key,[]);chunks.get(key).push([x,y]);
 }
 const sun=shadowSunModel(map.sun);
 const uniforms=new PIXI.UniformGroup({uFieldSize:{value:new Float32Array([field.w,field.h]),type:'vec2<f32>'},uSun:{value:new Float32Array([sun.directionX,sun.directionY,sun.slope]),type:'vec3<f32>'},uTint:{value:new Float32Array([1,1,1]),type:'vec3<f32>'}});
 shader=PIXI.Shader.from({gl:{vertex:VERTEX,fragment:FRAGMENT,name:'procedural-cliffs'},resources:{cliffUniforms:uniforms,uHeightField:texture.source}});
 const container=new PIXI.Container();renderer.layers.terrain.addChild(container);
 renderer._cliffs={destroy(){container.parent?.removeChild(container);container.destroy({children:true,texture:true,textureSource:true});}};
 for(const tiles of chunks.values()){
  const minX=Math.min(...tiles.map(t=>t[0]))*ts,minY=Math.min(...tiles.map(t=>t[1]))*ts;
  const width=(Math.max(...tiles.map(t=>t[0]))+1)*ts-minX,height=(Math.max(...tiles.map(t=>t[1]))+1)*ts-minY;
  const positions=new Float32Array(tiles.length*12);let at=0;
  for(const[x,y]of tiles){const l=x*ts,t=y*ts,r=l+ts,b=t+ts;positions.set([l,t,r,t,r,b,l,t,r,b,l,b],at);at+=12;}
  const geometry=new PIXI.Geometry({attributes:{aPosition:{buffer:positions,format:'float32x2'}}});
  let mesh=null,target=null,sprite=null;
  try {
   mesh=new PIXI.Mesh({geometry,shader});
   target=PIXI.RenderTexture.create({width,height,resolution:1});target.source.scaleMode='linear';
   sprite=new PIXI.Sprite(target);sprite.position.set(minX,minY);container.addChild(sprite);
   renderer.app.renderer.render({container:mesh,target,clear:true,transform:new PIXI.Matrix().translate(-minX,-minY)});
  } finally {
   mesh?.destroy();geometry.destroy(true);
   // Once attached, the container owns the target even if rendering throws.
   if(target&&!sprite?.parent)target.destroy(true);
  }
  texturePixels+=width*height;rockTiles+=tiles.length;
 }
 } catch(error) {
  renderer._cliffs?.destroy();renderer._cliffs=null;
  map.visualCliffHeight=null;
  throw error;
 } finally {shader?.destroy();texture?.destroy(true);}
 rebuildCliffReviewGrid(renderer,map);
 const summary={technique:'gpu-baked-raymarch',fieldMs,buildMs:performance.now()-started,fieldSamples:field.w*field.h,rockTiles,texturePixels,chunks:chunks.size,raySteps:32};
 renderer._cliffContourEvidence=summary;
}
