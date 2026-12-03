import {rocketPreviewAttachmentDepth,rocketPreviewFarToNear}from './rocket-preview-depth.mjs';
import fs from 'node:fs';import crypto from 'node:crypto';import {PNG}from 'pngjs';
import {materialMask}from './kriegsia-angle-candidate-pixels.mjs';
import {projectPoint}from './unit-pose-guide/geometry.mjs';
import {composeTeamPaintRgba}from '../../client/src/renderer/rigs/team_paint.js';
const root='client/assets/rigs/rocket-truck-raised-eight-candidate-v2',sourceRoot='client/assets/rigs/rocket-truck-raised-eight-candidate-v1',headings=['north','ne','east','se','south','sw','west','nw'];
// Source landmarks in each untouched source cell. Rear/front endpoints of outer rail top edges.
const planes=[
 [[174,329],[271,329],[174,148],[271,148]],
 [[63,245],[121,294],[244,60],[303,111]],
 [[49,208],[53,167],[285,105],[282,63]],
 [[146,45],[74,99],[272,102],[218,143]],
 [[170,35],[269,35],[170,143],[269,143]],
 [[302,39],[368,91],[135,134],[218,178]],
 [[395,160],[392,197],[161,75],[161,119]],
 [[379,247],[317,292],[204,60],[150,100]],
];
// Frontmost/rearmost wheel hubs on the visible side; N/S obscured axle positions inferred.
const wheels=[[[223,95],[223,335],0],[[361,174],[125,329],1],[[356,290],[84,290],1],[[328,312],[93,174],1],[[223,307],[223,86],0],[[142,323],[327,188],-1],[[91,300],[351,300],-1],[[107,188],[317,329],-1]];
const size=320,width=1280,height=640,worldScale=.5,worldPerMetre=11,ppu=worldPerMetre/worldScale;
const fixed=new PNG({width,height}),paint=new PNG({width,height}),records=[],bounds=[],contacts=[];
const add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]),mul=(a,s)=>a.map(x=>x*s),lerp=(a,b,t)=>add(mul(a,1-t),mul(b,t));
function load(family,h){const b=fs.readFileSync(`${sourceRoot}/sprites/${family}/${h}.png`),p=PNG.sync.read(b),data=new Float64Array(p.width*p.height*6),points=[];for(let n=0;n<p.width*p.height;n++){const i=n*4,j=n*6,r=p.data[i]/255,g=p.data[i+1]/255,b=p.data[i+2]/255,a=p.data[i+3]/255,m=materialMask(r*255,g*255,b*255),pa=a*m,fa=a-pa;data.set([(r-(r-g)*m)*fa,g*fa,(b-(b-g)*m)*fa,fa,Math.max(r,g,b)*pa,pa],j);if(p.data[i+3]>=64)points.push([n%p.width,Math.floor(n/p.width)]);}return{w:p.width,h:p.height,data,points,sha:crypto.createHash('sha256').update(b).digest('hex')};}
function axisEnds(src,expected){let cx=0,cy=0;for(const p of src.points){cx+=p[0];cy+=p[1];}cx/=src.points.length;cy/=src.points.length;let xx=0,xy=0,yy=0;for(const p of src.points){const x=p[0]-cx,y=p[1]-cy;xx+=x*x;xy+=x*y;yy+=y*y;}let a=.5*Math.atan2(2*xy,xx-yy),axis=[Math.cos(a),Math.sin(a)];if(axis[0]*expected[0]+axis[1]*expected[1]<0)axis=mul(axis,-1);const vals=src.points.map(p=>(p[0]-cx)*axis[0]+(p[1]-cy)*axis[1]);return{tail:add([cx,cy],mul(axis,Math.min(...vals))),tip:add([cx,cy],mul(axis,Math.max(...vals)))};}
function draw(sums,src,scale,angle,pivot,target,shape=null){
 const sourceAxis=shape?.axis??[1,0],lengthFactor=shape?.lengthFactor??1,widthFactor=shape?.widthFactor??1;
 const deform=v=>{const a=v[0]*sourceAxis[0]+v[1]*sourceAxis[1],b=-v[0]*sourceAxis[1]+v[1]*sourceAxis[0];return[a*lengthFactor*sourceAxis[0]-b*widthFactor*sourceAxis[1],a*lengthFactor*sourceAxis[1]+b*widthFactor*sourceAxis[0]];};
 const undeform=v=>{const a=(v[0]*sourceAxis[0]+v[1]*sourceAxis[1])/lengthFactor,b=(-v[0]*sourceAxis[1]+v[1]*sourceAxis[0])/widthFactor;return[a*sourceAxis[0]-b*sourceAxis[1],a*sourceAxis[1]+b*sourceAxis[0]];};const c=Math.cos(angle),s=Math.sin(angle),point=p=>{const q=deform(sub(p,pivot));return[target[0]+scale*(q[0]*c-q[1]*s),target[1]+scale*(q[0]*s+q[1]*c)];},corners=[[0,0],[src.w,0],[0,src.h],[src.w,src.h]].map(point);let clipped=0;
 for(let y=Math.max(0,Math.floor(Math.min(...corners.map(p=>p[1]))));y<Math.min(size,Math.ceil(Math.max(...corners.map(p=>p[1]))));y++)for(let x=Math.max(0,Math.floor(Math.min(...corners.map(p=>p[0]))));x<Math.min(size,Math.ceil(Math.max(...corners.map(p=>p[0]))));x++){
  const v=new Float64Array(6);for(let sy=0;sy<4;sy++)for(let sx=0;sx<4;sx++){
   const dx=(x+(sx+.5)/4-target[0])/scale,dy=(y+(sy+.5)/4-target[1])/scale,uv=undeform([c*dx+s*dy,-s*dx+c*dy]),px=pivot[0]+uv[0]-.5,py=pivot[1]+uv[1]-.5,ix=Math.floor(px),iy=Math.floor(py),fx=px-ix,fy=py-iy;
   for(let oy=0;oy<2;oy++)for(let ox=0;ox<2;ox++){const xx=ix+ox,yy=iy+oy;if(xx<0||yy<0||xx>=src.w||yy>=src.h)continue;const w=(ox?fx:1-fx)*(oy?fy:1-fy)/16,j=(yy*src.w+xx)*6;for(let k=0;k<6;k++)v[k]+=src.data[j+k]*w;}
  }
  const j=(y*size+x)*6,a=Math.min(1,v[3]+v[5]);for(let k=0;k<6;k++)sums[j+k]=v[k]+sums[j+k]*(1-a);
 }
 // Only covered source geometry, not transparent padding, must stay inside the target frame.
 for(const p of src.points){const q=point(p);if(q[0]<1||q[1]<1||q[0]>=size-1||q[1]>=size-1)clipped++;}if(clipped)throw Error('Clipped source coverage');
}
for(const [frame,heading]of headings.entries()){
 const truck=load('truck',heading),rocket=load('rocket',heading),[front,rear,side]=wheels[frame],opts={heading,elevationAboveGround:55,pixelsPerUnit:ppu};
 const modelFront=projectPoint([2.25,side*1.1,.55],opts),modelRear=projectPoint([-2.56,side*1.1,.55],opts),scale=Math.hypot(...sub(modelFront,modelRear))/Math.hypot(...sub(front,rear)),modelMid=mul(add(modelFront,modelRear),.5),sourceMid=mul(add(front,rear),.5),pivot=sub(sourceMid,mul(sub(modelMid,[512,470]),1/scale));
 const sums=new Float64Array(size*size*6);draw(sums,truck,scale,0,pivot,[160,176]);
 const plane=planes[frame],axis=sub(mul(add(plane[2],plane[3]),.5),mul(add(plane[0],plane[1]),.5)),ends=axisEnds(rocket,axis),srcAxis=sub(ends.tip,ends.tail),srcPivot=lerp(ends.tail,ends.tip,.41/1.08),attachments=[],drawJobs=[];
 // Literal layering of separately generated rocket sprites over the empty truck. Mounting is a
 // rigid mount plus explicit user-requested shape change; original source pixels remain immutable.
 for(const u of [.63,1.78,2.93])for(let rail=0;rail<6;rail++){
  const t=rail/5,back=lerp(plane[0],plane[1],t),forward=lerp(plane[2],plane[3],t),v=sub(forward,back),centre=add(lerp(back,forward,u/3.8),[0,-1.8]),target=add([160,176],mul(sub(centre,pivot),scale)),rScale=Math.hypot(...v)*(1.65/3.8)/Math.hypot(...srcAxis)*scale,angle=Math.atan2(v[1],v[0])-Math.atan2(srcAxis[1],srcAxis[0]);
  drawJobs.push({...rocketPreviewAttachmentDepth(heading,plane,rail,u),lengthFactor:1.08/1.65,widthFactor:2,row:[.63,1.78,2.93].indexOf(u),rail,target,uniformScale:rScale,attachmentRotationDegrees:angle*180/Math.PI});
 }
 drawJobs.sort(rocketPreviewFarToNear);
 for(const job of drawJobs){draw(sums,rocket,job.uniformScale,job.attachmentRotationDegrees*Math.PI/180,srcPivot,job.target,{axis:mul(srcAxis,1/Math.hypot(...srcAxis)),lengthFactor:job.lengthFactor,widthFactor:job.widthFactor});attachments.push(job);}
 let l=size,t=size,r=-1,b=-1;for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const i=(y*size+x)*6,j=((Math.floor(frame/4)*size+y)*width+frame%4*size+x)*4,fa=sums[i+3],pa=sums[i+5];if(fa+pa<=0)continue;
  fixed.data.set([fa?Math.round(sums[i]/fa*255):0,fa?Math.round(sums[i+1]/fa*255):0,fa?Math.round(sums[i+2]/fa*255):0,Math.round((pa<1?fa/(1-pa):0)*255)],j);const light=pa?Math.round(sums[i+4]/pa*255):0;paint.data.set([light,light,light,Math.round(pa*255)],j);
  if(fa+pa>.03){l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}
 }
 bounds.push({x:l,y:t,width:r-l+1,height:b-t+1});records.push({heading,frame,scale,sourcePivot:pivot,landmarks:{frontWheelHub:front,rearWheelHub:rear,visibleSide:side,railPlane:plane,uncertaintySourcePixels:side?5:12},truckSha256:truck.sha,rocketSha256:rocket.sha,attachments});
 const chassis=projectPoint([0,0,0],opts);contacts.push([chassis[0]-512,chassis[1]-470]);
}
const neutral=new PNG({width,height});neutral.data.set(composeTeamPaintRgba(fixed.data,paint.data,0xffffff));
const url='/assets/rigs/rocket-truck-raised-eight-candidate-v2/loaded-preview/',version='loaded-18-thick-depth-v3';
const spec={enabled:true,unit:'rocket_launcher',image:url+'neutral.png?v='+version,imageVersion:version,frameWidth:size,frameHeight:size,frameColumns:4,frameCount:8,idleFrame:0,directional:{firstFacing:-Math.PI/2,directionCount:8,runFrames:0,firingFrames:0},uprightBillboard:true,worldScale,worldPerMetre,anchorX:.5,anchorY:.5,frameOrigins:headings.map(()=>[160,176]),groundContactShadow:true,groundContactPoints:[{x:0,y:0,rx:27,ry:8}],frameDirections:[0,1,2,3,4,5,6,7],suppressNativeShadow:true,suppressRocketRack:true,poseGeometry:{frameBounds:bounds},teamPaint:{baseImage:url+'fixed.png?v='+version,paintImage:url+'paint.png?v='+version},targetColorAdjustment:{brightness:100,saturation:100,hue:100}};
const write=(p,b)=>{b=Buffer.from(b);if(process.argv.includes('--check')){if(!fs.existsSync(p)||!fs.readFileSync(p).equals(b))throw Error('Stale '+p);}else{fs.mkdirSync(p.slice(0,p.lastIndexOf('/')),{recursive:true});fs.writeFileSync(p,b);}};
for(const[n,p]of Object.entries({fixed,paint,neutral}))write(`${root}/loaded-preview/${n}.png`,PNG.sync.write(p));
write(`${root}/loaded-preview/registration.json`,JSON.stringify({worldPerMetre,method:'visible axle-spacing calibration; manual rail endpoints; user-requested shape revision: existing approved prop length scaled by 1.08/1.65 and transverse diameter by 2, then rail-aligned attachment',rowCount:3,rocketsPerRow:6,depthOrder:"ascending orthographic camera-space depth of model attachment centres, far to near; source rail order mapped to anatomical right",records},null,2)+'\n');
write('client/src/renderer/rigs/rocket_truck_loaded_thick_preview_metadata.js','// Local loaded Rocket Truck review only; separate source props composited for static loading.\nexport const STRIP='+JSON.stringify(spec,null,2)+';\n');
const sheet=new PNG({width,height});sheet.data.set(composeTeamPaintRgba(fixed.data,paint.data,0x0072b2));for(let i=0;i<sheet.data.length;i+=4){const a=sheet.data[i+3]/255;for(let c=0;c<3;c++)sheet.data[i+c]=Math.round(sheet.data[i+c]*a+[223,229,213][c]*(1-a));sheet.data[i+3]=255;}write(`${root}/loaded-preview/contact.png`,PNG.sync.write(sheet));
console.log(JSON.stringify({headings:8,rocketsPerTruck:18,attachments:records.reduce((s,r)=>s+r.attachments.length,0),clippedPixels:0}));
