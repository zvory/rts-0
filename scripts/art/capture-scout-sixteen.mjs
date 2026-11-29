import fs from 'node:fs';
import {PNG}from 'pngjs';
import {runCli}from '../interact/cli.ts';
process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS='1';
const dest='target/art-review/scout-sixteen';fs.mkdirSync(dest,{recursive:true});
const evidence={};
const call=async(ns,name,input)=>{const r=await runCli([ns,name,JSON.stringify(input)]);if(!r.ok)throw Error(`${name}: ${JSON.stringify(r.error)}`);return r.result;};
const save=()=>fs.writeFileSync(`${dest}/evidence.json`,JSON.stringify(evidence,null,2));
const local=async capture=>capture.preview.localPath?fs.readFileSync(capture.preview.localPath):Buffer.from(await(await fetch(capture.preview.url)).arrayBuffer());
try{
 const opened=await call('lab','open',{map:'1v1-no-terrain',seed:1,viewport:{width:1000,height:760,deviceScaleFactor:1}}),sessionId=opened.sessionId;evidence.opened=opened;
 await call('lab','catalog',{sessionId,categories:['players','units']});await call('lab','time',{sessionId,control:{action:'pause'}});
 await call('lab','spawn',{sessionId,spawns:[{owner:1,kind:'scout_car',x:2048,y:2048,alias:'subject'},{owner:2,kind:'scout_car',x:2208,y:2048,alias:'target'}]});
 await call('lab','update',{sessionId,updates:[{operation:'godMode',playerId:1,enabled:true},{operation:'godMode',playerId:2,enabled:true}]});
 await call('lab','order',{sessionId,playerId:2,command:{c:'holdPosition',units:['target']}});
 await call('lab','camera',{sessionId,camera:{action:'set',snapshot:{version:1,focus:{x:2048,y:2048},framingScale:2.6,boundsPolicy:'mapOverscroll'}}});
 await call('lab','select',{sessionId,refs:[]});
 evidence.fixedAnchor=[];const board=new PNG({width:1440,height:1440});
 for(let i=0;i<16;i++){
  const a=-Math.PI/2+i*Math.PI/8;
  await call('lab','order',{sessionId,playerId:1,command:{c:'move',units:['subject'],x:2048+Math.cos(a)*300,y:2048+Math.sin(a)*300}});
  await call('lab','time',{sessionId,control:{action:'step',ticks:65}});
  const aim=a+Math.PI/2;
  await call('lab','update',{sessionId,updates:[{operation:'move',entity:'subject',x:2048,y:2048},{operation:'move',entity:'target',x:2048+Math.cos(aim)*160,y:2048+Math.sin(aim)*160}]});
  await call('lab','time',{sessionId,control:{action:'step',ticks:20}});
  const shot=await call('lab','screenshot',{sessionId,name:`scout-sixteen-fixed-${i}`,presentation:'clean',viewport:{width:1000,height:760,deviceScaleFactor:1},subjects:['subject']});
  if(!shot.readiness.ready||shot.readiness.renderErrors.length)throw Error('Invalid fixed-anchor capture');
  const bytes=await local(shot);fs.writeFileSync(`${dest}/heading-${i}.png`,bytes);
  PNG.bitblt(PNG.sync.read(bytes),board,320,200,360,360,i%4*360,Math.floor(i/4)*360);
  evidence.fixedAnchor.push({direction:i,angle:a,capture:shot});save();
 }
 fs.writeFileSync(`${dest}/fixed-anchor-headings.png`,PNG.sync.write(board));
 await call('lab','update',{sessionId,updates:[{operation:'move',entity:'subject',x:2048,y:1920},{operation:'move',entity:'target',x:2048,y:2048}]});
 await call('lab','order',{sessionId,playerId:2,command:{c:'holdPosition',units:['target']}});
 await call('lab','time',{sessionId,control:{action:'step',ticks:30}});
 evidence.before=await call('lab','inspect',{sessionId,refs:['subject','target'],limit:2});
 const still=await call('lab','screenshot',{sessionId,name:'scout-sixteen-independent-aim',presentation:'clean',viewport:{width:1000,height:760,deviceScaleFactor:1},subjects:['subject','target']});
 if(!still.readiness.ready||still.readiness.renderErrors.length)throw Error('Invalid combat still');
 fs.writeFileSync(`${dest}/combat.png`,await local(still));evidence.still=still;
 for(let i=0;i<33;i++){
  const a=-Math.PI/2+(i+1)*Math.PI/8;
  await call('lab','order',{sessionId,playerId:1,command:{c:'move',units:['subject'],x:2048+Math.cos(a)*128,y:2048+Math.sin(a)*128,queued:i>0}});
 }
 console.log('Capturing sixteen-direction combat orbit');
 evidence.capture=await call('lab','capture-fixed',{sessionId,name:'scout-sixteen-body-shadows',fps:30,frameCount:540,viewport:{width:1000,height:760,deviceScaleFactor:1}});save();
 evidence.after=await call('lab','inspect',{sessionId,refs:['subject','target'],limit:2});
 evidence.export=await call('media','export',{artifactId:evidence.capture.artifactId,format:'webm',preset:'balanced'});
 evidence.publication=await call('media','publish',{artifactId:evidence.export.artifactId});save();
 console.log(JSON.stringify({publication:evidence.publication,fixedAnchorHeadings:evidence.fixedAnchor.length}));
}finally{await call('lab','shutdown',{});}
