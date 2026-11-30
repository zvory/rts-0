import fs from 'node:fs';
import { runCli } from '../interact/cli.ts';
const dest='output/tank-eight-integration';fs.mkdirSync(dest,{recursive:true});
const call=async(name,input)=>{const r=await runCli(['lab',name,JSON.stringify(input)]);if(!r.ok)throw Error(name+': '+JSON.stringify(r.error));return r.result;};
const evidence=[];let active=false;
try {for(const enabled of [false,true]) {
 process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS=enabled?'1':'0';
 const {sessionId}=await call('open',{map:'1v1-no-terrain',seed:1,viewport:{width:1000,height:760,deviceScaleFactor:1}});
 active=true;await call('catalog',{sessionId,categories:['players','units']});await call('time',{sessionId,control:{action:'pause'}});
 const spawns=Array.from({length:8},(_,i)=>({owner:1,kind:'tank',x:1748+i%4*200,y:1900+Math.floor(i/4)*240,alias:'tank_'+i}));
 await call('spawn',{sessionId,spawns});for(const[i,t]of spawns.entries()){const a=-Math.PI/2+i*Math.PI/4;await call('order',{sessionId,playerId:1,command:{c:'pointTanks',units:[t.alias],x:t.x+Math.cos(a)*200,y:t.y+Math.sin(a)*200}});}
 await call('time',{sessionId,control:{action:'step',ticks:100}});
 await call('camera',{sessionId,camera:{action:'set',snapshot:{version:1,focus:{x:2048,y:2020},framingScale:1.1,boundsPolicy:'mapOverscroll'}}});
 const capture=await call('screenshot',{sessionId,name:enabled?'tank-eight-experimental':'tank-default',presentation:'clean',viewport:{width:1000,height:760,deviceScaleFactor:1},subjects:spawns.map(t=>t.alias)});
 if(!capture.readiness.ready||capture.readiness.renderErrors.length)throw Error('Capture not ready');
 const png=capture.preview.localPath?fs.readFileSync(capture.preview.localPath):Buffer.from(await(await fetch(capture.preview.url)).arrayBuffer());
 fs.writeFileSync(dest+'/'+(enabled?'experimental':'default')+'.png',png);evidence.push({enabled,...capture});fs.writeFileSync(dest+'/evidence.json',JSON.stringify(evidence,null,2));await call('close',{sessionId});await call('shutdown',{});active=false;
 // Shutdown acknowledges before its private daemon directory has finished cleanup.
 await new Promise(resolve=>setTimeout(resolve,1000));
 console.log(JSON.stringify({enabled,ready:capture.readiness.ready,errors:capture.readiness.renderErrors}));
}} finally {if(active)await call('shutdown',{});}
