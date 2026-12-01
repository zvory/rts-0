import fs from 'node:fs';
import {PNG} from 'pngjs';
import {STRIP as PAIR} from '../../client/src/renderer/rigs/anti_tank_layered_candidate_metadata.js';
import {STRIP as CARDINAL} from '../../client/src/renderer/rigs/anti_tank_cardinal_candidate_metadata.js';
import {GROUNDING_GEOMETRY} from '../../client/src/renderer/rigs/anti_tank_grounding_geometry.js';
import {PAIRS,ROOT} from './at-gun-remaining-spec.mjs';
const root='client/assets/rigs/anti-tank-sixteen-review-v1',check=process.argv.includes('--check');
const headings=['north','nne','ne','ene','east','ese','se','sse','south','ssw','sw','wsw','west','wnw','nw','nnw'];
const sources=new Map();
for(const [d,name] of ['north','east','south','west'].entries())sources.set(name,{strip:CARDINAL,d,painted:true});
const grounded={...PAIR,shadowVolumesByFrame:PAIR.shadowVolumesByFrame.map((parts,f)=>[...parts.filter(p=>!p.id.endsWith('-beam')),...GROUNDING_GEOMETRY[f].slopedTrails,...GROUNDING_GEOMETRY[f].spades]),groundContactPointsByFrame:GROUNDING_GEOMETRY.map(g=>[...PAIR.groundContactPoints,...g.feet])};
for(const [d,name] of ['ne','sw'].entries())sources.set(name,{strip:grounded,d,painted:true});
for(const [pair,names]of Object.entries(PAIRS)){
 const strip=JSON.parse(fs.readFileSync(ROOT+'/generated/'+pair+'/strip.json'));
 for(const [d,name]of names.entries())sources.set(name,{strip,d,painted:false});
}
const allStrips=[],allRecords=[];
for(let page=0;page<4;page++){
const pageHeadings=Array.from({length:4},(_,d)=>headings[d*4+page]);
const size=256,columns=8,width=2048,height=1792,frameCount=56;
const target=Object.fromEntries(['fixed','paint','neutral'].map(k=>[k,new PNG({width,height})]));
const bounds=[],origins=[],muzzles=[],directions=[],shadows=[],contacts=[],records=[];
const atlases=new Map();
function read(strip,key){const file=key==='neutral'?strip.image:strip.teamPaint[key==='fixed'?'baseImage':'paintImage'];if(!atlases.has(file))atlases.set(file,PNG.sync.read(fs.readFileSync('client'+file)));return atlases.get(file);}
for(const [d,heading]of pageHeadings.entries()){
 const {strip,d:sd,painted}=sources.get(heading);
 if(strip.worldScale!==.5)throw Error('Combined source must be unscaled raw metadata');
 const spec=strip.directional,offset=(size-strip.frameWidth)/2;
 const entries=[[d,sd],[4+d,spec.deployedStart+sd],...Array.from({length:8},(_,p)=>[8+d*8+p,spec.setupStart+sd*8+p]),...Array.from({length:4},(_,p)=>[40+d*4+p,spec.firingStart+sd*4+p])];
 for(const [frame,from]of entries){
  for(const key of Object.keys(target))PNG.bitblt(read(strip,key),target[key],from%strip.frameColumns*strip.frameWidth,Math.floor(from/strip.frameColumns)*strip.frameHeight,strip.frameWidth,strip.frameHeight,frame%columns*size+offset,Math.floor(frame/columns)*size+offset);
  const b=strip.poseGeometry.frameBounds[from];bounds[frame]={...b,x:b.x+offset,y:b.y+offset};
  origins[frame]=strip.frameOrigins[from].map(v=>v+offset);muzzles[frame]=strip.poseGeometry.muzzleByFrame[from];
  shadows[frame]=strip.shadowVolumesByFrame[from];contacts[frame]=strip.groundContactPointsByFrame?.[from]??strip.groundContactPoints;directions[frame]=d;
  records.push({frame,heading,sourceImage:strip.image,sourceFrame:from,pixelTranslation:[offset,offset],appearance:painted?'user-accepted-painted-view':'3d-model-reference-generation-blocked'});
 }
}
const base='/assets/rigs/anti-tank-sixteen-review-v1/generated/p'+page+'/';
const strip={...CARDINAL,image:base+'neutral.png',imageVersion:'sixteen-mixed-model-review-1-p'+page,frameWidth:size,frameHeight:size,frameColumns:columns,frameCount,worldScale:.5,directional:{directionCount:4,firstFacing:-Math.PI/2+page*Math.PI/8,idleFrames:1,runFrames:0,runStart:4,deployedStart:4,setupStart:8,setupFrames:8,firingStart:40,firingFrames:4},frameDirections:directions,frameOrigins:origins,poseGeometry:{frameBounds:bounds,muzzleByFrame:muzzles},shadowVolumesByFrame:shadows,groundContactPoints:contacts[4],groundContactPointsByFrame:contacts,teamPaint:{baseImage:base+'fixed.png',paintImage:base+'paint.png'},supportWeaponHeadingIndices:Array.from({length:4},(_,d)=>d*4+page),modelReferenceHeadings:pageHeadings.filter(h=>!sources.get(h).painted)};
const outputs=new Map(Object.entries(target).map(([key,png])=>['generated/p'+page+'/'+key+'.png',PNG.sync.write(png)]));
outputs.set('generated/p'+page+'/strip.json',Buffer.from(JSON.stringify(strip,null,2)+'\n'));
if(!check)fs.mkdirSync(root+'/generated/p'+page,{recursive:true});
for(const[file,bytes]of outputs){if(check){if(!fs.readFileSync(root+'/'+file).equals(bytes))throw Error('Stale '+file);}else fs.writeFileSync(root+'/'+file,bytes);}
allStrips.push(strip);allRecords.push(...records.map(r=>({...r,page})));
}
const manifest={status:'six-accepted-painted-views-ten-model-references',paintedGenerationBlocked:true,blockedRequestId:'e1013e73-b597-4968-bd78-0020585bc3b2',headings,camera:{elevationAboveGround:55,tiltFromVertical:35},runtimeScaleFactor:.75,records:allRecords};
const outputs=new Map([['generated/manifest.json',Buffer.from(JSON.stringify(manifest,null,2)+'\n')],['../../../../client/src/renderer/rigs/anti_tank_sixteen_review_metadata.js',Buffer.from('export const STRIPS = '+JSON.stringify(allStrips)+';\n')]]);
for(const[file,bytes]of outputs){if(check){if(!fs.readFileSync(root+'/'+file).equals(bytes))throw Error('Stale '+file);}else fs.writeFileSync(root+'/'+file,bytes);}
console.log(JSON.stringify({frames:224,pages:4,paintedDirections:6,modelReferenceDirections:10,pageAtlas:[2048,1792],deterministic:check}));
