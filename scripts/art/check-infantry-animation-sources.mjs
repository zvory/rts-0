import fs from 'node:fs';import crypto from 'node:crypto';import {PNG}from'pngjs';import {extractCell}from'./infantry-static-review-pixels.mjs';import {ANIMATION_ROLES}from'./infantry-animation-poses.mjs';import{HEADINGS}from'./unit-pose-guide/geometry.mjs';
const root=new URL('../../client/assets/rigs/infantry-animation-55-v1/',import.meta.url),sources=[],warnings=[],failures=[],hash=b=>crypto.createHash('sha256').update(b).digest('hex');
for(const[unit,roles]of Object.entries(ANIMATION_ROLES))for(const heading of HEADINGS){
 const file=`sources/${unit}-${heading}.png`,prompt=`prompts/${unit}-${heading}.json`;
 try{const bytes=fs.readFileSync(new URL(file,root)),png=PNG.sync.read(bytes),meta=JSON.parse(fs.readFileSync(new URL(prompt,root)));
  if(meta.roles.join('|')!==roles.join('|')||meta.columns!==4||meta.rows!==4)throw Error('Frame roles/grid do not match');
  if([0,png.width-1,(png.height-1)*png.width,png.width*png.height-1].every(p=>png.data[p*4+3]>=8))throw Error('Background is not transparent');
  const frames=[],gaitHashes=[];
  for(let pose=0;pose<16;pose++){
   const s=extractCell(png,{column:pose%4,row:Math.floor(pose/4),columns:4,rows:4});if(s.paint.length<20)throw Error('Missing body/team material '+roles[pose]);
   if(s.border)warnings.push({unit,heading,pose,role:roles[pose],sourceBorderPixels:s.border});
   const cellSha256=hash(s.rgba);if(roles[pose].startsWith('run-'))gaitHashes.push(cellSha256);
   frames.push({pose,role:roles[pose],cell:s.sourceCell,corePixels:s.core.length,paintPixels:s.paint.length,sourceBorderPixels:s.border,sha256:cellSha256});
  }
  if(new Set(gaitHashes).size!==6)throw Error('Exact duplicate gait cell');
  sources.push({unit,heading,file,prompt,sha256:hash(bytes),width:png.width,height:png.height,frames});
 }catch(error){failures.push({unit,heading,error:error.message});}
}
const manifest={schemaVersion:1,status:failures.length?'technical-failures':'technically-complete-candidates',visualApproval:false,experimentalIntegration:'Explicitly requested by user; see user-review.json',camera:{elevationAboveGround:55,tiltFromVertical:35},headingOrder:HEADINGS,sourceSheetCount:sources.length,frameCount:sources.reduce((n,s)=>n+s.frames.length,0),sources,warnings,failures,technicalRepairHistory:fs.readdirSync(new URL('prompts/rejected/',root)).filter(f=>f.endsWith('.json')).map(file=>{const m=JSON.parse(fs.readFileSync(new URL('prompts/rejected/'+file,root)));return{unit:m.unit,heading:m.heading,rejected:'sources/rejected/'+file.replace('.json','.png'),reason:m.reason,replacement:'sources/'+m.unit+'-'+m.heading+'.png',tool:'built-in image_gen edit'};})};
fs.writeFileSync(new URL('source-validation.json',root),JSON.stringify(manifest,null,2)+'\n');console.log(JSON.stringify({sheets:sources.length,frames:manifest.frameCount,warnings,failures}));if(failures.length)process.exitCode=1;
