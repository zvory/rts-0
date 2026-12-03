import {ROCKET_LAUNCHER_BODY} from '../../client/src/config/rules_mirror.js';
import {renderGuide}from './unit-pose-guide/geometry.mjs';
import {registerBodySpan}from './rocket-truck-body-span-registration.mjs';
import {rocketPreviewAttachmentDepth,rocketPreviewFarToNear}from './rocket-preview-depth.mjs';
import fs from 'node:fs';import crypto from 'node:crypto';import {PNG}from 'pngjs';
import {materialMask}from './kriegsia-angle-candidate-pixels.mjs';
import {projectPoint}from './unit-pose-guide/geometry.mjs';
import {composeTeamPaintRgba}from '../../client/src/renderer/rigs/team_paint.js';
const root='client/assets/rigs/rocket-truck-sixteen-review-v2',sourceRoot='client/assets/rigs/rocket-truck-raised-eight-candidate-v1',intermediate='client/assets/rigs/rocket-truck-intermediate-eight-candidate-v1',headings=['north','nne','ne','ene','east','ese','se','sse','south','ssw','sw','wsw','west','wnw','nw','nnw'];
const previous=JSON.parse(fs.readFileSync('client/assets/rigs/rocket-truck-sixteen-review-v2/references/rail-landmarks.json'));
const modelBytes=fs.readFileSync('client/assets/rigs/rocket-truck-raised-model-candidate-v4/truck-empty.json'),model=JSON.parse(modelBytes),modelSha256=crypto.createHash('sha256').update(modelBytes).digest('hex');
const rocketHeadings=['north','ne','east','se','south','sw','west','nw'];
// Source landmarks in each untouched source cell. Rear/front endpoints of outer rail top edges.
const planes=previous.records.map(r=>r.landmarks.railPlane);
const size=320,width=1280,height=1280,worldScale=.5,modelChassisLength=model.primitives.find(p=>p.id==='chassis').size[0],worldPerMetre=ROCKET_LAUNCHER_BODY.length/modelChassisLength,ppu=worldPerMetre/worldScale;
const fixed=new PNG({width,height}),paint=new PNG({width,height}),records=[],bounds=Array(16),contacts=[];
const add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]),mul=(a,s)=>a.map(x=>x*s),lerp=(a,b,t)=>add(mul(a,1-t),mul(b,t));
function load(family,h){const b=fs.readFileSync(family==='truck'?(headings.indexOf(h)%2?`${intermediate}/sprites/${h}.png`:`${sourceRoot}/sprites/truck/${h}.png`):`${sourceRoot}/sprites/rocket/${rocketHeadings[Math.floor(headings.indexOf(h)/2)]}.png`),p=PNG.sync.read(b),data=new Float64Array(p.width*p.height*6),points=[];for(let n=0;n<p.width*p.height;n++){const i=n*4,j=n*6,r=p.data[i]/255,g=p.data[i+1]/255,b=p.data[i+2]/255,a=p.data[i+3]/255,m=materialMask(r*255,g*255,b*255),pa=a*m,fa=a-pa;data.set([(r-(r-g)*m)*fa,g*fa,(b-(b-g)*m)*fa,fa,Math.max(r,g,b)*pa,pa],j);if(p.data[i+3]>=64)points.push([n%p.width,Math.floor(n/p.width)]);}return{image:p,w:p.width,h:p.height,data,points,sha:crypto.createHash('sha256').update(b).digest('hex')};}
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
 const truck=load('truck',heading),rocket=load('rocket',heading),opts={heading,elevationAboveGround:55,pixelsPerUnit:110},modelGuide=renderGuide(model,opts),axisRaw=sub(projectPoint([3,0,.8],opts),projectPoint([-3,0,.8],opts)),bodyAxis=mul(axisRaw,1/Math.hypot(...axisRaw)),bodyRegistration=registerBodySpan(truck.image,modelGuide.png,{axis:bodyAxis,modelPixelsPerMetre:110,targetPixelsPerMetre:ppu}),scale=bodyRegistration.scale,pivot=bodyRegistration.sourcePivot;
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
 bounds[frame]={x:l,y:t,width:r-l+1,height:b-t+1};records.push({heading,frame,scale,sourcePivot:pivot,bodyRegistration,previousScale:previous.records[frame].scale,landmarks:{railPlane:plane},truckSha256:truck.sha,rocketSha256:rocket.sha,attachments});
 const chassis=projectPoint([0,0,0],opts);contacts.push([chassis[0]-512,chassis[1]-470]);
}
records.sort((a,b)=>a.frame-b.frame);
const neutral=new PNG({width,height});neutral.data.set(composeTeamPaintRgba(fixed.data,paint.data,0xffffff));
const url='/assets/rigs/rocket-truck-sixteen-review-v2/loaded-preview/',version='sixteen-model-footprint-3';
const spec={enabled:true,unit:'rocket_launcher',image:url+'neutral.png?v='+version,imageVersion:version,frameWidth:size,frameHeight:size,frameColumns:4,frameCount:16,idleFrame:0,directional:{firstFacing:-Math.PI/2,directionCount:16,runFrames:0,firingFrames:0},uprightBillboard:true,worldScale,worldPerMetre,anchorX:.5,anchorY:.5,frameOrigins:Array.from({length:16},()=>[160,176]),groundContactShadow:true,groundContactPoints:[{x:0,y:0,rx:ROCKET_LAUNCHER_BODY.length/2,ry:ROCKET_LAUNCHER_BODY.width/2}],frameDirections:Array.from({length:16},(_,i)=>i),suppressNativeShadow:true,suppressRocketRack:true,poseGeometry:{frameBounds:bounds},teamPaint:{baseImage:url+'fixed.png?v='+version,paintImage:url+'paint.png?v='+version},targetColorAdjustment:{brightness:100,saturation:100,hue:100}};
const write=(p,b)=>{b=Buffer.from(b);if(process.argv.includes('--check')){if(!fs.existsSync(p)||!fs.readFileSync(p).equals(b))throw Error('Stale '+p);}else{fs.mkdirSync(p.slice(0,p.lastIndexOf('/')),{recursive:true});fs.writeFileSync(p,b);}};
for(const[n,p]of Object.entries({fixed,paint,neutral}))write(`${root}/loaded-preview/${n}.png`,PNG.sync.write(p));
write(`${root}/loaded-preview/registration.json`,JSON.stringify({worldPerMetre,gameplayBody:ROCKET_LAUNCHER_BODY,modelChassisLength,relativeToElevenPixelsPerMetre:worldPerMetre/11,modelSha256,modelSource:'rocket-truck-raised-model-candidate-v4/truck-empty.json',method:'uniform scale from robust saturated painted vehicle span along projected chassis axis; clean broad centroid translation; source artwork unchanged',rowCount:3,rocketsPerRow:6,depthOrder:"ascending orthographic camera-space depth of model attachment centres, far to near; source rail order mapped to anatomical right",records},null,2)+'\n');
write(`${root}/extent-audit.json`,JSON.stringify({status:'Long painted chassis-axis span equality does not imply camera, width/height or silhouette parity',records:records.map(record=>{const fit=record.bodyRegistration,conversion=fit.targetPixelsPerMetre/fit.modelPixelsPerMetre;return{heading:record.heading,widthRelativeError:(fit.source.bounds.right-fit.source.bounds.left)*record.scale/((fit.model.bounds.right-fit.model.bounds.left)*conversion)-1,heightRelativeError:(fit.source.bounds.bottom-fit.source.bounds.top)*record.scale/((fit.model.bounds.bottom-fit.model.bounds.top)*conversion)-1};})},null,2)+'\n');
write('client/src/renderer/rigs/rocket_truck_sixteen_model_scale_metadata.js','// Local loaded Rocket Truck review only; separate source props composited for static loading.\nexport const STRIP='+JSON.stringify(spec,null,2)+';\n');
const sheet=new PNG({width,height});sheet.data.set(composeTeamPaintRgba(fixed.data,paint.data,0x0072b2));for(let i=0;i<sheet.data.length;i+=4){const a=sheet.data[i+3]/255;for(let c=0;c<3;c++)sheet.data[i+c]=Math.round(sheet.data[i+c]*a+[223,229,213][c]*(1-a));sheet.data[i+3]=255;}write(`${root}/loaded-preview/contact.png`,PNG.sync.write(sheet));
console.log(JSON.stringify({headings:16,rocketsPerTruck:18,attachments:records.reduce((s,r)=>s+r.attachments.length,0),clippedPixels:0}));
