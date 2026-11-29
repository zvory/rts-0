import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { runCli } from '../interact/cli.ts';
process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS='1';
const label=process.argv[2]==='before'?'before':'after';
const dest=path.resolve('output/tank-size-shadow-'+label);fs.mkdirSync(dest,{recursive:true});
const call=async(name,input)=>{const r=await runCli(['lab',name,JSON.stringify(input)]);if(!r.ok)throw Error(name+': '+JSON.stringify(r.error));return r.result;};
const headings=['north','ne','east','se','south','sw','west','nw'],evidence=[];
let active=false;
try {
 const opened=await call('open',{map:'afrika-2v2',seed:1,viewport:{width:1000,height:760,deviceScaleFactor:1}}),sessionId=opened.sessionId;active=true;
 await call('catalog',{sessionId,categories:['players','units']});await call('time',{sessionId,control:{action:'pause'}});
 await call('spawn',{sessionId,spawns:[{owner:1,kind:'tank',x:3200,y:2048,alias:'subject'},{owner:2,kind:'tank',x:3200,y:2192,alias:'target'}]});
 await call('update',{sessionId,updates:[{operation:'godMode',playerId:1,enabled:true},{operation:'godMode',playerId:2,enabled:true}]});
 await call('order',{sessionId,playerId:2,command:{c:'holdPosition',units:['target']}});
 await call('camera',{sessionId,camera:{action:'set',snapshot:{version:1,focus:{x:3200,y:2048},framingScale:2.2,boundsPolicy:'mapOverscroll'}}});
 const sheet=new PNG({width:1440,height:720});
 for(const[i,h]of headings.entries()){
  const a=-Math.PI/2+i*Math.PI/4;
  await call('order',{sessionId,playerId:1,command:{c:'pointTanks',units:['subject'],x:3200+Math.cos(a)*200,y:2048+Math.sin(a)*200}});
  await call('time',{sessionId,control:{action:'step',ticks:100}});
  const inspected=await call('inspect',{sessionId,refs:['subject','target'],limit:2});
  const capture=await call('screenshot',{sessionId,name:'tank-'+label+'-'+h,presentation:'clean',viewport:{width:1000,height:760,deviceScaleFactor:1},subjects:['subject','target']});
  if(!capture.readiness.ready||capture.readiness.renderErrors.length)throw Error('Capture not ready');
  const bytes=capture.preview.localPath?fs.readFileSync(capture.preview.localPath):Buffer.from(await(await fetch(capture.preview.url)).arrayBuffer());
  const p=PNG.sync.read(bytes);fs.writeFileSync(dest+'/'+h+'.png',bytes);PNG.bitblt(p,sheet,320,200,360,360,i%4*360,Math.floor(i/4)*360);
  evidence.push({heading:h,opened,inspected,capture});fs.writeFileSync(dest+'/evidence.json',JSON.stringify(evidence,null,2));
 }
 fs.writeFileSync(dest+'/fixed-anchor-headings.png',PNG.sync.write(sheet));
 if(process.argv.includes('--video')){
  const media=async(name,input)=>{const r=await runCli(['media',name,JSON.stringify(input)]);if(!r.ok)throw Error(name+': '+JSON.stringify(r.error));return r.result;};
  const clips=[];
  for(let i=0;i<8;i++){
   const a=-Math.PI/2+i*Math.PI/4;
   await call('order',{sessionId,playerId:1,command:{c:'pointTanks',units:['subject'],x:3200+Math.cos(a)*200,y:2048+Math.sin(a)*200}});
   clips.push(await call('capture-fixed',{sessionId,name:'tank-fixed-anchor-'+headings[i],fps:10,frameCount:20,viewport:{width:1000,height:760,deviceScaleFactor:1}}));
  }
  const first=await media('compare',{artifacts:clips.slice(0,4).map(c=>c.artifactId),labels:['North','Northeast','East','Southeast'],layout:'concat',preset:'balanced'});
  const second=await media('compare',{artifacts:clips.slice(4).map(c=>c.artifactId),labels:['South','Southwest','West','Northwest'],layout:'concat',preset:'balanced'});
  const combined=await media('compare',{artifacts:[first.artifactId,second.artifactId],labels:['Model-calibrated tank 1 of 2','Model-calibrated tank 2 of 2'],layout:'concat',preset:'balanced'});
  const published=await media('publish',{artifactId:combined.artifactId});
  fs.writeFileSync(dest+'/video-evidence.json',JSON.stringify({clips,first,second,combined,published},null,2));
  console.log(JSON.stringify({video:published}));
 }
 console.log(JSON.stringify({label,captures:evidence.length,file:dest+'/fixed-anchor-headings.png'}));
} finally {if(active)await call('shutdown',{});}
