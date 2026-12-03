import fs from 'node:fs';
import assert from 'node:assert/strict';
import {runCli} from '../interact/cli.ts';

process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS='1';
const dest='output/mortar-prototype';
fs.mkdirSync(dest,{recursive:true});
const call=async(name,input)=>{
  const result=await runCli(['lab',name,JSON.stringify(input)]);
  if(!result.ok)throw Error(`${name}: ${JSON.stringify(result.error)}`);
  return result.result;
};
try {
  const {sessionId}=await call('open',{visualProfile:'mortar-directional-prototype',
    map:'1v1-no-terrain',seed:1,viewport:{width:1000,height:700,deviceScaleFactor:1}});
  await call('catalog',{sessionId,categories:['players','units']});
  await call('time',{sessionId,control:{action:'pause'}});
  await call('spawn',{sessionId,spawns:[
    {owner:1,kind:'mortar_team',x:1960,y:1900,alias:'mortar-blue'},
    {owner:2,kind:'mortar_team',x:2040,y:1900,alias:'mortar-orange'},
    {owner:1,kind:'rifleman',x:1900,y:1900,alias:'rifleman'},
  ]});
  await call('select',{sessionId,refs:['mortar-blue']});
  const capture=await call('screenshot',{sessionId,name:'mortar-ne-prototype-scale',
    presentation:'clean',viewport:{width:1000,height:700,deviceScaleFactor:1},
    subjects:['mortar-blue','mortar-orange','rifleman']});
  assert.ok(capture.readiness.ready);
  assert.equal(capture.readiness.renderErrors.length,0);
  fs.writeFileSync(`${dest}/capture.json`,JSON.stringify(capture,null,2));
  if(capture.preview.localPath)fs.copyFileSync(capture.preview.localPath,`${dest}/in-game.png`);
  else {
    const response=await fetch(capture.preview.url);
    if(!response.ok)throw Error(`Capture download: ${response.status}`);
    fs.writeFileSync(`${dest}/in-game.png`,Buffer.from(await response.arrayBuffer()));
  }
  console.log(JSON.stringify({file:`${dest}/in-game.png`,preview:capture.preview,ready:true}));
} finally {await call('shutdown',{});}
