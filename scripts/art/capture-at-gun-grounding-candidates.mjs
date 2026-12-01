import fs from 'node:fs';
import path from 'node:path';
import {runCli} from '../interact/cli.ts';
import {MediaStore} from '../interact/media_store.ts';
import {AT_GROUNDING_CANDIDATES} from '../../client/src/renderer/rigs/anti_tank_grounding_candidates.js';
const output=path.resolve(process.argv[2]||'target/at-gun-grounding-review');
fs.mkdirSync(output,{recursive:true});
const command=async(name,input={})=>{
 const response=await runCli(['lab',name,JSON.stringify(input)]);
 if(!response.ok)throw Error(name+': '+JSON.stringify(response.error));
 return response.result;
};
const viewport={width:1100,height:600,deviceScaleFactor:2},camera={version:1,focus:{x:2000,y:1920},framingScale:4,boundsPolicy:'mapOverscroll'};
const entries=process.argv.includes('--baseline')?[{id:'anti-tank-pair',label:'Current baseline'}]:AT_GROUNDING_CANDIDATES;
const results=[];
try{
 for(const [index,candidate]of entries.entries()){
  const {sessionId}=await command('open',{scenario:'anti-tank-pair-candidate',visualProfile:candidate.id,viewport});
  await command('catalog',{sessionId,categories:['players','units']});
  await command('time',{sessionId,control:{action:'pause'}});
  await command('time',{sessionId,control:{action:'seek',tick:920}});
  await command('remove',{sessionId,refs:[213,214,215]});
  await command('update',{sessionId,updates:[{operation:'move',entity:211,x:1950,y:1920},{operation:'move',entity:212,x:2050,y:1920}]});
  await command('time',{sessionId,control:{action:'step',ticks:1}});
  await command('select',{sessionId,refs:[]});
  await command('camera',{sessionId,camera:{action:'set',snapshot:camera}});
  const scene=await command('inspect',{sessionId,refs:[211,212],cameraViewport:true,limit:2});
  if(scene.entities.some(e=>e.setupState!=='deployed'||e.targetId!=null))throw Error('Grounding comparison requires stationary deployed guns without targets');
  const capture=await command('capture-fixed',{sessionId,name:'grounding-'+(index+1),fps:30,frameCount:1,visualStartMs:1000000,viewport});
  // Recover the known retained lossless PNG via its media record, without directory
  // searches or re-encoding a video into a screenshot.
  const media=new MediaStore().read(capture.artifactId),frame=media.provenance.frames?.[0];
  if(!frame?.representativePath||frame.visualTimeMs!==1000000)throw Error('Missing deterministic screenshot');
  const file=path.join(output,candidate.id+'.png');fs.copyFileSync(frame.representativePath,file);
  results.push({candidate:candidate.id,label:candidate.label,image:file,tick:frame.tick,visualTimeMs:frame.visualTimeMs,sha256:frame.sha256,camera,viewport,scene,artifactId:capture.artifactId});
  fs.writeFileSync(path.join(output,'manifest.json'),JSON.stringify({cameraElevationAboveGround:55,sun:{azimuthDegrees:315,elevationDegrees:35},headingLayout:'NE left, SW right',results},null,2)+'\n');
  console.log(JSON.stringify({candidate:candidate.id,image:file,tick:frame.tick,visualTimeMs:frame.visualTimeMs}));
  await command('close',{sessionId});
 }
}finally{
 await command('shutdown');
}
