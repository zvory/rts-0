import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {extractCell,materialMask} from './kriegsia-angle-candidate-pixels.mjs';
import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';
import {modelTriangles} from './unit-pose-guide/geometry.mjs';
import {SCOUT_SIXTEEN_STRIP as scout} from '../../client/src/renderer/rigs/scout_sixteen_metadata.js';
import {COMMAND_CAR_BODY,SCOUT_CAR_BODY} from '../../client/src/config.js';
const root='client/assets/rigs/kriegsia-command-sixteen-v1',check=process.argv.includes('--check');
const write=(p,b)=>{b=Buffer.from(b);if(check){if(!fs.existsSync(p)||!fs.readFileSync(p).equals(b))throw Error(`Stale ${p}`);}else fs.writeFileSync(p,b);};
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const read=p=>PNG.sync.read(fs.readFileSync(p));
const accepted=JSON.parse(fs.readFileSync(`${root}/references/accepted-eight-registration.json`));
const size=400,width=1600,height=1600,origin=[200,260],ratio=COMMAND_CAR_BODY.length/SCOUT_CAR_BODY.length,worldPerMetre=scout.worldPerMetre*ratio,worldScale=worldPerMetre/32;
const fixed=new PNG({width,height}),paint=new PNG({width,height}),records=[],bounds=[],sources={};
const evenFixed=read(`${root}/sources/accepted-eight-fixed.png`),evenPaint=read(`${root}/sources/accepted-eight-paint.png`);
const scoutImage=read('client'+scout.image.split('?')[0]);
const headings=['north','nne','ne','ene','east','ese','se','sse','south','ssw','sw','wsw','west','wnw','nw','nnw'];
const annotations=[
 {heading:'nne',file:'nne-retry.png',cell:0,columns:1,rows:1,hood:[694,365],polygon:[[333,801],[358,728],[521,434],[541,383],[625,283],[646,256],[854,331],[897,378],[869,514],[733,806],[673,902],[620,911]]},
 {heading:'ene',cell:1,hood:[326,189],polygon:[[58,231],[74,190],[228,146],[228,130],[247,133],[311,137],[382,173],[406,221],[396,269],[327,305],[173,344],[110,326]]},
 {heading:'ese',cell:2,hood:[329,251],polygon:[[59,236],[88,193],[103,146],[246,179],[269,161],[288,165],[287,196],[379,230],[396,271],[382,310],[290,345],[123,298]]},
 {heading:'sse',cell:3,hood:[246,310],polygon:[[95,189],[109,143],[171,116],[221,125],[289,224],[315,263],[338,350],[322,383],[249,407],[175,370],[121,250]]},
 {heading:'ssw',cell:4,hood:[174,283],polygon:[[97,306],[112,263],[155,212],[152,185],[176,164],[206,103],[242,86],[300,104],[344,153],[326,231],[258,355],[231,377],[149,354]]},
 {heading:'wsw',cell:5,hood:[111,257],polygon:[[43,234],[62,199],[159,167],[154,141],[172,128],[202,152],[307,135],[359,177],[379,218],[375,264],[312,291],[129,330],[81,300]]},
 {heading:'wnw',cell:6,hood:[118,163],polygon:[[30,216],[54,171],[83,107],[168,122],[188,105],[208,111],[209,143],[338,184],[383,226],[363,278],[292,317],[118,271]]},
 {heading:'nnw',cell:7,hood:[145,97],polygon:[[73,119],[80,78],[153,47],[211,69],[251,139],[263,174],[333,294],[311,323],[235,349],[165,308],[111,224]]},
];
const inside=(x,y,ps)=>{let hit=false;for(let i=0,j=ps.length-1;i<ps.length;j=i++){const a=ps[i],b=ps[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;};
const alphaArea=(png,frame)=>{let a=0;const x=frame%scout.frameColumns*320,y=Math.floor(frame/scout.frameColumns)*320;for(let yy=0;yy<320;yy++)for(let xx=0;xx<320;xx++)a+=png.data[((y+yy)*png.width+x+xx)*4+3]/255;return a*scout.worldScale**2;};
let maxError=0;
for(let d=0;d<16;d++){
 const dx=d%4*size,dy=Math.floor(d/4)*size;
 if(d%2===0){
  const old=d/2,sx=old%4*size,sy=Math.floor(old/4)*size;
  PNG.bitblt(evenFixed,fixed,sx,sy,size,size,dx,dy);PNG.bitblt(evenPaint,paint,sx,sy,size,size,dx,dy);
  records.push({...accepted.records[old],frame:d,acceptedEightFrame:old,source:'sources/accepted-eight-fixed.png',preservedExactly:true});
 }else{
  const a=annotations[(d-1)/2],file=`${root}/sources/${a.file||'intermediates-seven.png'}`,bytes=fs.readFileSync(file);sources[file]=hash(bytes);
  const columns=a.columns||4,rows=a.rows||2,src=extractCell(PNG.sync.read(bytes),{column:a.cell%columns,row:Math.floor(a.cell/columns),columns,rows});
  const selected=src.body.filter(p=>inside(p%src.w,Math.floor(p/src.w),a.polygon));
  const sourceArea=selected.reduce((sum,p)=>sum+src.rgba[p*4+3]/255,0),scoutArea=alphaArea(scoutImage,d),scale=Math.sqrt(scoutArea*ratio**2/worldScale**2/sourceArea);
  if(!Number.isFinite(scale)||sourceArea<100)throw Error(`Invalid registration ${a.heading}`);
  const angle=-Math.PI/2+d*Math.PI/8,elev=55*Math.PI/180,hood=[1.35*Math.cos(angle)*32,(1.35*Math.sin(angle)*Math.sin(elev)-1.03*Math.cos(elev))*32];
  const pivot=a.hood.map((v,i)=>v-hood[i]/scale),offset=origin.map((v,i)=>v-pivot[i]*scale),sums=new Float64Array(size*size*7);
  let clipped=0;
  for(const p of src.body){
   const i=p*4,[r,g,b,aa]=src.rgba.subarray(i,i+4),alpha=aa/255,m=materialMask(r,g,b),pa=alpha*m,fa=alpha-pa;
   const values=[(r-(r-g)*m)/255*fa,g/255*fa,(b-(b-g)*m)/255*fa,fa,Math.max(r,g,b)/255*pa,pa,alpha];
   const x0=p%src.w*scale+offset[0],y0=Math.floor(p/src.w)*scale+offset[1],x1=x0+scale,y1=y0+scale;
   if(x0<1||y0<1||x1>size-1||y1>size-1)clipped++;
   for(let y=Math.max(0,Math.floor(y0));y<Math.min(size,Math.ceil(y1));y++)for(let x=Math.max(0,Math.floor(x0));x<Math.min(size,Math.ceil(x1));x++){
    const weight=Math.max(0,Math.min(x1,x+1)-Math.max(x0,x))*Math.max(0,Math.min(y1,y+1)-Math.max(y0,y)),j=(y*size+x)*7;
    for(let c=0;c<7;c++)sums[j+c]+=values[c]*weight;
   }
  }
  if(clipped)throw Error(`${a.heading}: clipped ${clipped}`);
  let fixedCoverage=0,paintCoverage=0;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const j=(y*size+x)*7,i=((dy+y)*width+dx+x)*4,fa=sums[j+3],pa=sums[j+5];if(fa+pa<=0)continue;
   fixed.data.set([fa?Math.round(sums[j]/fa*255):0,fa?Math.round(sums[j+1]/fa*255):0,fa?Math.round(sums[j+2]/fa*255):0,Math.round((pa<1?fa/(1-pa):0)*255)],i);
   const light=pa?Math.round(sums[j+4]/pa*255):0;paint.data.set([light,light,light,Math.round(pa*255)],i);
   const actual=paint.data[i+3]+fixed.data[i+3]*(1-paint.data[i+3]/255),error=Math.abs(Math.round(actual)-Math.round(sums[j+6]*255));maxError=Math.max(maxError,error);
   fixedCoverage+=fixed.data[i+3];paintCoverage+=paint.data[i+3];
  }
  if(!fixedCoverage||!paintCoverage)throw Error(`Missing material ${a.heading}`);
  records.push({heading:a.heading,frame:d,source:file,sourceCell:src.sourceCell,sourceSha256:hash(bytes),bodyMeasurementPolygon:a.polygon,sourceBodyArea:sourceArea,scoutBodyWorldArea:scoutArea,measuredLinearRatio:Math.sqrt(sourceArea*scale**2*worldScale**2/scoutArea),sourceHoodCenter:a.hood,sourceGroundOrigin:pivot,targetGroundOrigin:origin,scale,worldScale,clipped,uncertaintySourcePixels:6,status:'new-candidate-not-user-visually-approved'});
 }
 let l=size,t=size,r=-1,b=-1;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){const i=((dy+y)*width+dx+x)*4;if(fixed.data[i+3]+paint.data[i+3]>8){l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}}
 if(r<l)throw Error(`Empty ${d}`);bounds.push({x:l,y:t,width:r-l+1,height:b-t+1});
}
if(maxError>1)throw Error(`Coverage error ${maxError}`);
// Conservative shadow boxes are derived from this same physical generation model.
const modelFile=`${root}/references/posed-model.json`,model=JSON.parse(fs.readFileSync(modelFile));
const groups=[['running-gear',p=>/^(chassis|tire-|hub-|bumper-|front-fender|rear-fender)/.test(p.id)],['body-shell',p=>/^(floor|hood|nose-grille|left-side|right-side|rear-panel)/.test(p.id)],['cabin-and-cargo',p=>/^(windshield|front-seat|radio-|equipment-|rear-gold|map-pack|cable-reel|reel-flange)/.test(p.id)],...[-1,1].map(n=>[`antenna-${n}`,p=>p.id===`antenna-base-${n}`||p.id===`antenna-whip-${n}`])];
const shadowParts=groups.map(([id,predicate])=>{
 const primitives=model.primitives.filter(predicate),points=modelTriangles({...model,primitives}).flatMap(t=>t.points),lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 for(const p of points)for(let a=0;a<3;a++){lo[a]=Math.min(lo[a],p[a]);hi[a]=Math.max(hi[a],p[a]);}
 return{id,center:lo.map((n,i)=>(n+hi[i])/2),size:lo.map((n,i)=>hi[i]-n),yaw:0,pitch:0,sourcePrimitiveIds:primitives.map(p=>p.id)};
});
const contact=model.primitives.find(p=>p.id.startsWith('chassis'));
const shadowVolumes=shadowParts.map(p=>({center:p.center.map(v=>v*worldPerMetre),size:p.size.map(v=>v*worldPerMetre),yaw:p.yaw,pitch:p.pitch}));
const url='/assets/rigs/kriegsia-command-sixteen-v1/review/',version='command-sixteen-v1';
const strip={enabled:true,unit:'command_car',image:url+'command-neutral.png?v='+version,imageVersion:version,frameWidth:size,frameHeight:size,frameColumns:4,frameCount:16,idleFrame:0,directional:{firstFacing:-Math.PI/2,directionCount:16,runFrames:0,firingFrames:0},worldScale,worldPerMetre,uprightBillboard:true,anchorX:.5,anchorY:.5,frameOrigins:Array.from({length:16},()=>origin),frameDirections:Array.from({length:16},(_,i)=>i),groundContactShadow:true,groundContactPointsByFrame:Array.from({length:16},()=>[{x:contact.center[0]*worldPerMetre,y:contact.center[1]*worldPerMetre,rx:contact.size[0]*worldPerMetre/2,ry:contact.size[1]*worldPerMetre/2}]),shadowVolumesByFrame:Array.from({length:16},()=>shadowVolumes),poseGeometry:{frameBounds:bounds},teamPaint:{baseImage:url+'command-fixed.png?v='+version,paintImage:url+'command-paint.png?v='+version},targetColorAdjustment:{brightness:100,saturation:100,hue:100}};
const neutral=new PNG({width,height});neutral.data.set(composeTeamPaintRgba(fixed.data,paint.data,0xffffff));
for(const [n,p]of Object.entries({fixed,paint,neutral}))write(`${root}/review/command-${n}.png`,PNG.sync.write(p));
write(`${root}/packing.json`,JSON.stringify({headings,worldScale,worldPerMetre,gameBodyLengthRatio:ratio,alphaCoverageErrorMax:maxError,method:'User-requested antenna-excluded alpha-weighted body area against matching live scout body frame; hood center registers ground origin independently. Exact rectangle-area premultiplied material filtering.',sources,records},null,2)+'\n');
write(`${root}/shadow-model.json`,JSON.stringify({source:{file:modelFile,sha256:hash(fs.readFileSync(modelFile))},units:'metres',worldPerMetre,contact:{center:contact.center,size:contact.size},parts:shadowParts},null,2)+'\n');
write(`${root}/review/strip.json`,JSON.stringify(strip,null,2)+'\n');
const approvedStrip={...strip,image:'/assets/rigs/kriegsia-command-sixteen-v1/sources/accepted-eight-neutral.png?v='+version,imageVersion:version+'-accepted-eight',frameCount:8,directional:{...strip.directional,directionCount:8},frameOrigins:strip.frameOrigins.slice(0,8),frameDirections:Array.from({length:8},(_,i)=>i),groundContactPointsByFrame:strip.groundContactPointsByFrame.slice(0,8),shadowVolumesByFrame:strip.shadowVolumesByFrame.slice(0,8),poseGeometry:{frameBounds:bounds.filter((_,i)=>i%2===0)},teamPaint:{baseImage:'/assets/rigs/kriegsia-command-sixteen-v1/sources/accepted-eight-fixed.png?v='+version,paintImage:'/assets/rigs/kriegsia-command-sixteen-v1/sources/accepted-eight-paint.png?v='+version}};
write('client/src/renderer/rigs/command_sixteen_metadata.js','// Generated by scripts/art/pack-command-sixteen.mjs.\nexport const COMMAND_SIXTEEN_STRIP = '+JSON.stringify(strip)+';\nexport const COMMAND_ACCEPTED_EIGHT_STRIP = '+JSON.stringify(approvedStrip)+';\n');
console.log(JSON.stringify({frames:16,acceptedEightPixelsPreserved:true,clipped:0,alphaCoverageErrorMax:maxError,deterministicCheck:check}));
