import fs from 'node:fs';
import {PNG} from 'pngjs';
import {extractCell, materialMask} from './kriegsia-angle-candidate-pixels.mjs';
import {projectPoint} from './unit-pose-guide/geometry.mjs';
import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';
const write=(file,bytes)=>{if(process.argv.includes('--check')){if(!fs.existsSync(file)||!fs.readFileSync(file).equals(Buffer.from(bytes)))throw Error('Stale generated file '+file);}else fs.writeFileSync(file,bytes);};
const root='client/assets/rigs/kriegsia-tank-sixteen-candidate-v2',old='client/assets/rigs/kriegsia-tank-eight-review-v1';
const landmarks=JSON.parse(fs.readFileSync(root+'/landmarks.json'));
const prior=JSON.parse(fs.readFileSync(old+'/packing.json'));
const spec=JSON.parse(fs.readFileSync(old+'/review/strip.json'));
const headings=['north','nne','ne','ene','east','ese','se','sse','south','ssw','sw','wsw','west','wnw','nw','nnw'];
const width=1920,height=1920,size=320,columns=6,worldScale=.5,worldPerMetre=11;
const fixed=new PNG({width,height}),paint=new PNG({width,height}),expected=new Uint8Array(width*height),origins=[],bounds=[],records=[],muzzles=[];
const area=ps=>Math.abs(ps.reduce((s,p,i)=>{const q=ps[(i+1)%ps.length];return s+p[0]*q[1]-p[1]*q[0];},0))/2;
// Convex paint envelopes register the body without letting dark roof details or barrel pixels shift its centroid.
function paintedEnvelope(cell){
 const points=cell.paint.filter(p=>cell.rgba[p*4+3]>=240&&materialMask(...cell.rgba.subarray(p*4,p*4+3))>.8).map(p=>[p%cell.w,Math.floor(p/cell.w)]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 const cross=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
 const half=ps=>{const out=[];for(const p of ps){while(out.length>=2&&cross(out[out.length-2],out[out.length-1],p)<=0)out.pop();out.push(p);}return out;};
 const lo=half(points),hi=half([...points].reverse());lo.pop();hi.pop();const vertices=lo.concat(hi);let signed=0,cx=0,cy=0;
 for(let i=0;i<vertices.length;i++){const a=vertices[i],b=vertices[(i+1)%vertices.length],c=a[0]*b[1]-b[0]*a[1];signed+=c;cx+=(a[0]+b[0])*c;cy+=(a[1]+b[1])*c;}
 if(!signed)throw Error('Missing body envelope');return{area:Math.abs(signed)/2,center:[cx/(3*signed),cy/(3*signed)],vertices};
}
for(const[partIndex,part]of['hull','turret'].entries())for(const[direction,heading]of headings.entries()){
 const frame=partIndex*16+direction;let src,scale,sourcePivot,registration,tip;
 const oldRecord=prior.records.find(r=>r.part===part&&r.heading===heading);
 const isOld=direction%2===0;
 const raw=PNG.sync.read(fs.readFileSync(isOld?old+'/sources/'+part+'-eight.png':root+'/sources/'+part+'-eight.png'));
 const sourceIndex=isOld?oldRecord.sourceCellIndex:landmarks[part][heading].sourceCellIndex;
 src=extractCell(raw,{column:sourceIndex%4,row:Math.floor(sourceIndex/4),columns:4,rows:2,rejectRed:false});
 const referenceRoot=isOld?old:root;
 const guide=extractCell(PNG.sync.read(fs.readFileSync(referenceRoot+'/references/'+part+'/guide-'+heading+'.png')),{rejectRed:false});
 const gm=JSON.parse(fs.readFileSync(referenceRoot+'/references/'+part+'/manifest.json'));
 const modelOrigin=[512,470],ppu=gm.pixelsPerUnit;
 if(part==='hull'){
   const corners=isOld?oldRecord.registration.deckCorners:landmarks.hull[heading].corners;
   const localCorners=corners.map(v=>[v[0]-src.sourceCell.left,v[1]-src.sourceCell.top]);
   const sourceArea=area(localCorners),targetArea=1695.898668811937/worldScale**2;
   scale=Math.sqrt(targetArea/sourceArea);
   const deckCenter=localCorners.reduce((s,v)=>s.map((n,i)=>n+v[i]/4),[0,0]);
   const projectedDeck=projectPoint([0,0,1.52],{heading,elevationAboveGround:55,pixelsPerUnit:worldPerMetre/worldScale});
   sourcePivot=deckCenter.map((n,i)=>n-(projectedDeck[i]-modelOrigin[i])/scale);
   registration={method:'model-deck-centre-and-area',deckCorners:corners,deckCenter,sourceArea,targetArea,packedDeckAreaWorldPixels:sourceArea*(scale*worldScale)**2};
   const projectedRing=projectPoint([.25,0,1.56],{heading,elevationAboveGround:55,pixelsPerUnit:worldPerMetre/worldScale});
   registration.calculatedRingSource=sourcePivot.map((n,i)=>n+(projectedRing[i]-modelOrigin[i])/scale+([src.sourceCell.left,src.sourceCell.top][i]));
 }else{
   const sourcePaint=paintedEnvelope(src),guidePaint=paintedEnvelope(guide);
   scale=Math.sqrt(guidePaint.area/sourcePaint.area)/ppu*worldPerMetre/worldScale;
   const sourceCenter=sourcePaint.center,guideCenter=guidePaint.center;
   sourcePivot=sourceCenter.map((n,i)=>n-(guideCenter[i]-modelOrigin[i])/ppu*(worldPerMetre/worldScale)/scale);
   registration={method:'model-body-envelope-area-and-centroid',sourceArea:sourcePaint.area,guideArea:guidePaint.area,sourceCenter,guideCenter,sourceEnvelope:sourcePaint.vertices,guideEnvelope:guidePaint.vertices};
   const tip=isOld?spec.muzzleOffsets[direction/2].map((n,i)=>n/oldRecord.scale/worldScale+oldRecord.sourcePivot[i]+[oldRecord.sourceCell.left,oldRecord.sourceCell.top][i]):landmarks.turret[heading].tip;
   muzzles.push(tip.map((n,i)=>(n-[src.sourceCell.left,src.sourceCell.top][i]-sourcePivot[i])*scale*worldScale));
 }
 registration.background='source-alpha-only-no-color-key';
 const target=[160,176],ox=target[0]-sourcePivot[0]*scale,oy=target[1]-sourcePivot[1]*scale;
 const sums=new Float64Array(size*size*6);let clipped=0;
 for(const p of src.body){const i=p*4,r=src.rgba[i]/255,g=src.rgba[i+1]/255,b=src.rgba[i+2]/255,alpha=src.rgba[i+3]/255,m=materialMask(r*255,g*255,b*255),pa=alpha*m,fa=alpha-pa,layers=[(r-(r-g)*m)*fa,g*fa,(b-(b-g)*m)*fa,fa,Math.max(r,g,b)*pa,pa];const x0=p%src.w*scale+ox,y0=Math.floor(p/src.w)*scale+oy,x1=x0+scale,y1=y0+scale;if(x0<0||y0<0||x1>size||y1>size)clipped++;
 for(let y=Math.max(0,Math.floor(y0));y<Math.min(size,Math.ceil(y1));y++)for(let x=Math.max(0,Math.floor(x0));x<Math.min(size,Math.ceil(x1));x++){const coverage=Math.max(0,Math.min(x1,x+1)-Math.max(x0,x))*Math.max(0,Math.min(y1,y+1)-Math.max(y0,y)),j=(y*size+x)*6;for(let c=0;c<6;c++)sums[j+c]+=layers[c]*coverage;}}
 if(clipped)throw Error('Clipped '+part+' '+heading);
 let l=size,t=size,r=-1,b=-1;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){const i=(y*size+x)*6,p=(Math.floor(frame/columns)*size+y)*width+frame%columns*size+x,j=p*4,fa=sums[i+3],pa=sums[i+5];if(fa+pa<=0)continue;fixed.data.set([fa?Math.round(sums[i]/fa*255):0,fa?Math.round(sums[i+1]/fa*255):0,fa?Math.round(sums[i+2]/fa*255):0,Math.round((pa<1?fa/(1-pa):0)*255)],j);const light=pa?Math.round(sums[i+4]/pa*255):0;paint.data.set([light,light,light,Math.round(pa*255)],j);expected[p]=Math.round((fa+pa)*255);if(fa+pa>8/255){l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}}
 origins.push(target);bounds.push({x:l,y:t,width:r-l+1,height:b-t+1});records.push({part,heading,frame,scale,sourcePivot,registration,clipped});
}
let maxError=0;for(const team of[0xffffff,0x0072b2,0xd55e00]){const rgba=composeTeamPaintRgba(fixed.data,paint.data,team);for(let p=0;p<expected.length;p++)maxError=Math.max(maxError,Math.abs(rgba[p*4+3]-expected[p]));}if(maxError>1)throw Error('Alpha error');
const neutral=new PNG({width,height});neutral.data.set(composeTeamPaintRgba(fixed.data,paint.data,0xffffff));fs.mkdirSync(root+'/review',{recursive:true});for(const[n,p]of Object.entries({fixed,paint,neutral}))write(root+'/review/tank-'+n+'.png',PNG.sync.write(p));
const url='/assets/rigs/kriegsia-tank-sixteen-candidate-v2/review/';Object.assign(spec,{image:url+'tank-neutral.png',imageVersion:'candidate-sixteen-v2-model-registration',frameCount:32,frameColumns:columns,frameOrigins:origins,muzzleOffsets:muzzles,poseGeometry:{frameBounds:bounds,topByDirection:headings.map((_,i)=>Math.min(bounds[i].y,bounds[i+16].y))},teamPaint:{baseImage:url+'tank-fixed.png',paintImage:url+'tank-paint.png'}});spec.directional.directionCount=16;
delete spec.groundContactShadow;
write(root+'/review/strip.json',JSON.stringify(spec,null,2));write(root+'/packing.json',JSON.stringify({status:'user-approved-with-known-visual-issues',maxAlphaError:maxError,worldPerMetre,records},null,2));write('client/src/renderer/rigs/tank_eight_metadata.js','// Sixteen-heading tank approved by the user for experimental graphics, 2026-11-29.\nexport const TANK_EIGHT_STRIP = '+JSON.stringify(spec,null,2)+';\n');console.log(JSON.stringify({componentViews:32,newViews:16,maxAlphaError:maxError,clipped:0}));
