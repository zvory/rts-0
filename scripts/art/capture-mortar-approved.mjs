import fs from 'node:fs';
import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import {runCli} from '../interact/cli.ts';

process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS='1';
const out='target/mortar-approved-review';fs.mkdirSync(out,{recursive:true});
const call=async(name,input)=>{const r=await runCli(['lab',name,JSON.stringify(input)]);if(!r.ok)throw Error(`${name}: ${JSON.stringify(r.error)}`);return r.result;};
try{
 const {sessionId}=await call('open',{map:'1v1-no-terrain',seed:1,viewport:{width:1000,height:700,deviceScaleFactor:1}});
 await call('catalog',{sessionId,categories:['players','units']});
 await call('time',{sessionId,control:{action:'pause'}});
 await call('spawn',{sessionId,spawns:[{owner:1,kind:'mortar_team',x:2000,y:1940,alias:'subject'},{owner:1,kind:'rifleman',x:1940,y:1940,alias:'reference'}]});
 await call('camera',{sessionId,camera:{action:'set',snapshot:{version:1,focus:{x:2000,y:1940},framingScale:2.4,boundsPolicy:'mapOverscroll'}}});
 await call('select',{sessionId,refs:['subject']});
 const board=new PNG({width:1000,height:220}),evidence=[];
 for(const[i,h]of[0,2,4,8,12].entries()){
  const a=-Math.PI/2+h*Math.PI/8;
  await call('order',{sessionId,playerId:1,command:{c:'move',units:['subject'],x:2000+Math.cos(a)*150,y:1940+Math.sin(a)*150}});
  await call('time',{sessionId,control:{action:'step',ticks:90}});
  await call('order',{sessionId,playerId:1,command:{c:'holdPosition',units:['subject']}});
  await call('update',{sessionId,updates:[{operation:'move',entity:'subject',x:2000,y:1940}]});
  const shot=await call('screenshot',{sessionId,name:'mortar-approved-five-'+h,presentation:'clean',viewport:{width:1000,height:700,deviceScaleFactor:1},subjects:['subject','reference']});
  assert.ok(shot.readiness.ready);assert.equal(shot.readiness.renderErrors.length,0);
  const bytes=shot.preview.localPath?fs.readFileSync(shot.preview.localPath):Buffer.from(await(await fetch(shot.preview.url)).arrayBuffer());
  fs.writeFileSync(`${out}/heading-${h}.png`,bytes);
  PNG.bitblt(PNG.sync.read(bytes),board,400,220,200,220,i*200,0);evidence.push({h,shot});
 }
 fs.writeFileSync(`${out}/fixed-anchor.png`,PNG.sync.write(board));
 fs.writeFileSync(`${out}/evidence.json`,JSON.stringify(evidence,null,2));
 console.log(JSON.stringify({file:`${out}/fixed-anchor.png`,views:5,ready:true}));
}finally{await runCli(['lab','shutdown','{}']);}
