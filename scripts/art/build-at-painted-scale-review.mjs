import fs from 'node:fs';import crypto from 'node:crypto';import {PNG} from 'pngjs';
import {extractCell} from './infantry-static-review-pixels.mjs';import {rasterizeInfantryFrame} from './infantry-packing.mjs';import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';
const root='client/assets/rigs/anti-tank-painted-redo-v1',check=process.argv.includes('--check');
const specs=[['north','anti-tank-cardinal-candidate-v1/sources/ns-layers.png',0,-Math.PI/2],['east','anti-tank-cardinal-candidate-v1/sources/ew-layers.png',0,0,[285,249]],['south','anti-tank-cardinal-candidate-v1/sources/ns-layers.png',1,Math.PI/2],['west','anti-tank-cardinal-candidate-v1/sources/ew-layers.png',1,Math.PI,[239,246]],['ne','anti-tank-pair-candidate-v2/sources/layers.png',0,-Math.PI/4],['se','anti-tank-painted-redo-v1/sources/nwse-layers.png',1,Math.PI/4],['sw','anti-tank-pair-candidate-v2/sources/layers.png',1,3*Math.PI/4],['nw','anti-tank-painted-redo-v1/sources/nwse-layers.png',0,-3*Math.PI/4]];
function tires(cell,angle){
 const n=cell.w,mask=new Uint8Array(n*n),seen=new Uint8Array(n*n),components=[];
 for(let p=0;p<mask.length;p++){const[r,g,b,a]=cell.rgba.subarray(p*4,p*4+4);if(a>180&&Math.max(r,g,b)<65&&Math.max(r,g,b)-Math.min(r,g,b)<25)mask[p]=1;}
 for(let start=0;start<mask.length;start++)if(mask[start]&&!seen[start]){
  const pixels=[start];seen[start]=1;for(let k=0;k<pixels.length;k++){
   const p=pixels[k],x=p%n,y=Math.floor(p/n);
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const xx=x+dx,yy=y+dy,j=yy*n+xx;if(xx>=0&&yy>=0&&xx<n&&yy<n&&mask[j]&&!seen[j]){seen[j]=1;pixels.push(j);}}
  }
  if(pixels.length<900)continue;
  const xs=pixels.map(p=>p%n),ys=pixels.map(p=>Math.floor(p/n));
  const bounds=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
  let u=[Math.cos(angle)*Math.sin(55*Math.PI/180),Math.sin(angle)];const length=Math.hypot(...u);u=u.map(v=>v/length);
  const sorted=pixels.map(p=>({point:[p%n,Math.floor(p/n)],distance:(p%n)*u[0]+Math.floor(p/n)*u[1]})).sort((a,b)=>a.distance-b.distance);
  components.push({area:pixels.length,center:[(bounds[0]+bounds[2])/2,(bounds[1]+bounds[3])/2],bounds,majorAxisDirection:u,diameter:sorted.at(-1).distance-sorted[0].distance,majorAxisEndpoints:[sorted[0].point,sorted.at(-1).point]});
 }
 const pair=components.sort((a,b)=>b.area-a.area).slice(0,2);
 if(pair.length!==2||pair.some(p=>p.diameter<50||p.diameter>130))throw Error('Wheel feature detection failed');
 return pair;
}
const size=512,columns=4,width=2048,height=1024,target=Object.fromEntries(['fixed','paint','coverage'].map(k=>[k,new PNG({width,height})])),records=[];
for(const [frame,[heading,relative,row,angle,axleOverride]]of specs.entries()){
 const file='client/assets/rigs/'+relative,bytes=fs.readFileSync(file),source=PNG.sync.read(bytes);
 if(source.width!==1536||source.height!==1024)throw Error('Expected native3x2 component source');
 const base=extractCell(source,{columns:3,rows:2,column:1,row}),assembled=extractCell(source,{columns:3,rows:2,column:0,row}),wheels=tires(base,angle),diameter=Math.max(...wheels.map(w=>w.diameter));
 const axle=axleOverride??[0,1].map(axis=>(wheels[0].center[axis]+wheels[1].center[axis])/2);
 const pivot=[axle[0],axle[1]+diameter*.5*Math.cos(55*Math.PI/180)];
 // Review magnification is fixed. Runtime calibration is recorded separately:
 // 1.04m*14px/m, followed by the already-requested0.75 global size multiplier.
 const displayDiameter=75,packed=rasterizeInfantryFrame({cell:assembled,sourceWorldUnitsPerPixel:.5*displayDiameter/diameter,sourcePivot:pivot,texturePivot:[256,235],target,frame,columns,frameWidth:size});
 records.push({heading,source:relative,sourceSha256:crypto.createHash('sha256').update(bytes).digest('hex'),sourceCell:{column:0,row},wheelFeatures:wheels,measuredWheelMajorAxisPixels:diameter,sourceAxleCenter:axle,axleMethod:axleOverride?'Manually marked visible chassis axle pin (wheel partly joins the dark axle stem)':'Midpoint of the two tire bounding centers',sourceGroundAnchor:pivot,sourceWorldUnitsPerPixel:1.04*14/diameter,worldWheelDiameterAfterRequestedScale:1.04*14*.75,previewWheelDiameterPixels:displayDiameter,previewScale:packed.scale,clipped:packed.clipped,status:['nw','se'].includes(heading)?'new-painted-candidate-deployed-only':'existing-painted-reference-recalibration-preview'});
}
const png=new PNG({width,height});png.data.set(composeTeamPaintRgba(target.fixed.data,target.paint.data,0x0072b2));
const report={status:'painted-only-scale-review-not-runtime-integration',camera:{elevationAboveGround:55,tiltFromVertical:35},layout:specs.map(s=>s[0]),wheelPhysicalDiameterMetres:1.04,globalRuntimeSizeFactor:.75,previewMagnification:'Fixed75-pixel wheel major axis; equal model wheel diameter, no outline fitting or nonuniform stretching.',newSetupAnimationAvailable:false,remainingPaintedBearingsAvailable:false,records};
const outputs=new Map([['review/painted-eight-scale-review.png',PNG.sync.write(png)],['review/wheel-calibration.json',Buffer.from(JSON.stringify(report,null,2)+'\n')]]);
if(!check)fs.mkdirSync(root+'/review',{recursive:true});for(const[file,bytes]of outputs){if(check){if(!fs.readFileSync(root+'/'+file).equals(bytes))throw Error('Stale '+file);}else fs.writeFileSync(root+'/'+file,bytes);}
console.log(JSON.stringify(records.map(r=>({heading:r.heading,sourceWheelPixels:+r.measuredWheelMajorAxisPixels.toFixed(2),previewWheelPixels:r.previewWheelDiameterPixels,worldWheelPixels:r.worldWheelDiameterAfterRequestedScale}))));
