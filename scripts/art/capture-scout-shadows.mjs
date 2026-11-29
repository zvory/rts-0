import fs from 'node:fs';
import {runCli}from '../interact/cli.ts';
process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS='1';
const dest='target/art-review/scout-shadows';fs.mkdirSync(dest,{recursive:true});
const call=async(name,input)=>{const r=await runCli(['lab',name,JSON.stringify(input)]);if(!r.ok)throw Error(`${name}: ${JSON.stringify(r.error)}`);return r.result;};
const evidence=[];
try{
 const{sessionId}=await call('open',{map:'afrika-2v2',seed:1,viewport:{width:1000,height:760,deviceScaleFactor:1}});
 await call('catalog',{sessionId,categories:['players','units']});await call('time',{sessionId,control:{action:'pause'}});
 await call('spawn',{sessionId,spawns:[{owner:1,kind:'scout_car',x:3200,y:2048,alias:'subject'},{owner:2,kind:'scout_car',x:3200,y:1888,alias:'target'}]});
 await call('update',{sessionId,updates:[{operation:'godMode',playerId:1,enabled:true},{operation:'godMode',playerId:2,enabled:true}]});
 await call('camera',{sessionId,camera:{action:'set',snapshot:{version:1,focus:{x:3200,y:2048},framingScale:3,boundsPolicy:'mapOverscroll'}}});
 await call('order',{sessionId,playerId:1,command:{c:'holdPosition',units:['subject']}});
 for(const[i,p]of[{x:3200,y:1888},{x:3200,y:2208}].entries()){
  await call('update',{sessionId,updates:[{operation:'move',entity:'target',...p}]});
  await call('order',{sessionId,playerId:2,command:{c:'holdPosition',units:['target']}});
  await call('time',{sessionId,control:{action:'step',ticks:80}});
  const capture=await call('screenshot',{sessionId,name:`scout-sunlit-body-only-${i}`,presentation:'clean',viewport:{width:1000,height:760,deviceScaleFactor:1},subjects:['subject']});
  if(!capture.readiness.ready||capture.readiness.renderErrors.length)throw Error('Invalid sunlit shadow capture');
  const bytes=capture.preview.localPath?fs.readFileSync(capture.preview.localPath):Buffer.from(await(await fetch(capture.preview.url)).arrayBuffer());fs.writeFileSync(`${dest}/gun-${i}.png`,bytes);evidence.push(capture);
 }
 fs.writeFileSync(`${dest}/evidence.json`,JSON.stringify(evidence,null,2));console.log(JSON.stringify({captures:evidence.map(e=>e.preview)}));
}finally{await call('shutdown',{});}
