import { createWorkerSafeCanvas } from './raster_primitives.js';
import { RESOURCE_DEPOT_MODEL_SCALE } from './rigs/resource_depot_visual_scale.js';

// User-approved dry hardpack; native terrain remains visible through its broken margins.
const SIZE=1024, EXTENT=112, PIXEL_WORLD=EXTENT*2/SIZE;
const APPROVED_SEED=4181;
const MATERIALS=new WeakMap();
const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v));
const smooth=(lo,hi,v)=>{const t=clamp((v-lo)/(hi-lo));return t*t*(3-2*t);};
function hash(x,y,seed=0) {
  let n=Math.imul(x|0,374761393)^Math.imul(y|0,668265263)^Math.imul(seed|0,1274126177);
  n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296;
}
function noise(x,y,seed) {
  const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
  const u=fx*fx*(3-2*fx),v=fy*fy*(3-2*fy);
  const a=hash(ix,iy,seed),b=hash(ix+1,iy,seed),c=hash(ix,iy+1,seed),d=hash(ix+1,iy+1,seed);
  return (a+(b-a)*u)*(1-v)+(c+(d-c)*u)*v;
}
function fbm(x,y,seed) {
  return noise(x,y,seed)*.55+noise(x*2.13+13,y*2.13-7,seed+1)*.28+noise(x*4.61-11,y*4.61+5,seed+2)*.17;
}
function soilEdge(x,y,seed) {
  // The inner core covers the full 4x4 footprint. Noise breaks the margins rather
  // than decorating a superellipse with disconnected vector dots.
  const qx=Math.abs(x)-65,qy=Math.abs(y)-61;
  const box=Math.hypot(Math.max(qx,0),Math.max(qy,0))+Math.min(Math.max(qx,qy),0)-13;
  return box+(fbm(x*.065,y*.065,seed)-.5)*14+(noise(x*.31,y*.31,seed+19)-.5)*3.2;
}
function rut(x,y,centre,seed) {
  const curve=centre+Math.sin((y-18)*.035)*1.3+noise(y*.11,centre,seed)*.7;
  const dx=Math.abs(x-curve),jitter=(noise(y*.7,centre,seed+5)-.5)*.5;
  const length=smooth(10,24,y)*(1-smooth(77,102,y));
  const shoulder=(1-smooth(2.1+jitter,6.2+jitter,dx))*length;
  const groove=(1-smooth(.8+jitter,2+jitter,dx))*length;
  const tread=(1-smooth(.15,.8,Math.abs(Math.sin(y*1.25))))*(1-smooth(1.7,3,dx))*length;
  return {shoulder,groove,tread};
}
export function dryHardpackPixels(seed) {
  const pixels=new Uint8ClampedArray(SIZE*SIZE*4);
  for(let py=0;py<SIZE;py++)for(let px=0;px<SIZE;px++) {
    const x=(px+.5)*PIXEL_WORLD-EXTENT,y=(py+.5)*PIXEL_WORLD-EXTENT;
    const edge=soilEdge(x,y,seed),field=1-smooth(-3,7,edge);
    const r1=rut(x,y,14*RESOURCE_DEPOT_MODEL_SCALE,seed),r2=rut(x,y,30*RESOURCE_DEPOT_MODEL_SCALE,seed);
    const shoulders=Math.max(r1.shoulder,r2.shoulder),grooves=Math.max(r1.groove,r2.groove);
    let alpha=Math.max(field,shoulders*.78);
    // Sparse alpha flecks near the margin let actual native sand show through.
    if(edge>-5)alpha*=.72+.28*smooth(.18,.70,noise(x*.9,y*.9,seed+42));
    if(alpha<.004)continue;
    const broad=fbm(x*.036,y*.036,seed+72)-.5;
    const mid=fbm(x*.18,y*.18,seed+105)-.5;
    const fine=noise(x*1.7,y*1.7,seed+121)-.5;
    const grit=hash(px,py,seed+231)-.5;
    const ridges=noise(x*.7,y*1.3,seed+17)-noise((x+.35)*.7,(y+.28)*1.3,seed+17);
    const variation=broad*30+mid*20+fine*9+grit*10+ridges*11;
    const handling=Math.exp(-Math.pow((y-31-Math.sin(x*.06)*3)/5,2))*.05;
    const shade=1-grooves*.25-shoulders*.035-handling;
    const warm=mid*5;
    const i=(py*SIZE+px)*4;
    pixels[i]=(140+variation+warm)*shade;
    pixels[i+1]=(113+variation*.88)*shade;
    pixels[i+2]=(78+variation*.64-warm*.25)*shade;
    // Fine pale dust collects at the lip; intermittent treads stay softened.
    const lip=Math.max(0,shoulders-grooves)*2.8;
    pixels[i]+=lip;pixels[i+1]+=lip*.9;pixels[i+2]+=lip*.7;
    const tread=Math.max(r1.tread,r2.tread)*.045;
    pixels[i]*=1-tread;pixels[i+1]*=1-tread;pixels[i+2]*=1-tread;
    pixels[i+3]=alpha*255;
  }
  // A few actual angular stones, not a blanket gravel texture.
  for(let n=0;n<54;n++) {
    const x=(hash(n,1,seed)-.5)*154,y=(hash(n,2,seed)-.5)*145;
    if(soilEdge(x,y,seed)>1)continue;
    const radius=.22+hash(n,3,seed)*.6,cx=Math.round((x+EXTENT)/PIXEL_WORLD),cy=Math.round((y+EXTENT)/PIXEL_WORLD);
    const rp=Math.ceil(radius/PIXEL_WORLD+2);
    for(let oy=-rp;oy<=rp;oy++)for(let ox=-rp;ox<=rp;ox++) {
      const px=cx+ox,py=cy+oy;if(px<0||py<0||px>=SIZE||py>=SIZE)continue;
      const u=ox*PIXEL_WORLD,v=oy*PIXEL_WORLD;
      const a=Math.atan2(v,u),irregular=.89+.1*Math.sin(a*3+n)+.07*Math.cos(a*5-n);
      const shape=1-smooth(radius*.62,radius,Math.hypot(u,v*1.25)/irregular);
      if(shape<=0)continue;
      const i=(py*SIZE+px)*4,light=clamp(-(u+v)*.24,-.13,.13),color=154+hash(n,4,seed)*29+light*90;
      for(let c=0;c<3;c++)pixels[i+c]=pixels[i+c]*(1-shape)+(color-[0,12,30][c])*shape;
    }
  }
  return {width:SIZE,height:SIZE,pixels};
}
function createMaterial(renderer) {
  let shared=MATERIALS.get(renderer);
  if(!shared) {
    const field=dryHardpackPixels(APPROVED_SEED),canvas=createWorkerSafeCanvas(SIZE,SIZE),ctx=canvas.getContext('2d');
    const image=ctx.createImageData(SIZE,SIZE);image.data.set(field.pixels);ctx.putImageData(image,0,0);
    const texture=PIXI.Texture.from(canvas);texture.source.scaleMode='linear';
    shared={texture,canvas,refs:0};MATERIALS.set(renderer,shared);
  }
  shared.refs++;
  const sprite=new PIXI.Sprite(shared.texture);sprite.width=EXTENT*2;sprite.height=EXTENT*2;
  let released=false;
  return {sprite,destroy(){
    if(released)return;released=true;
    if(--shared.refs===0){shared.texture.destroy(true);shared.canvas.width=shared.canvas.height=0;MATERIALS.delete(renderer);}
  }};
}
export function drawResourceDepotDirtYard(renderer,entity,alpha=1) {
  const key=`depot-dry-hardpack|${entity.x}|${entity.y}|${alpha}`;
  const g=renderer._staticSlot('buildingShadows',`warehouseYard:${entity.id}`,key);
  g.position.set(0,0);
  if(!g.rtsDirtMaterial) {
    const material=createMaterial(renderer);g.rtsDirtMaterial=material;g.addChild(material.sprite);
    const destroy=g.destroy.bind(g);
    g.destroy=(options)=>{try{destroy({...options,children:true});}finally{material.destroy();}};
  }
  g.rtsDirtMaterial.sprite.position.set(entity.x-EXTENT,entity.y-EXTENT);
  g.rtsDirtMaterial.sprite.alpha=alpha;
  g.rtsStaticRenderKey=key;
}
