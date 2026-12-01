import fs from 'node:fs';
import { runCli } from '../interact/cli.ts';
process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS = '1';
const dest = 'target/art-review/scout-scale';
fs.mkdirSync(dest, {recursive:true});
const evidence = {};
async function call(ns, name, input) {
  const r = await runCli([ns, name, JSON.stringify(input)]);
  if (!r.ok) throw Error(name + ': ' + JSON.stringify(r.error));
  return r.result;
}
function save() { fs.writeFileSync(dest+'/evidence.json', JSON.stringify(evidence,null,2)); }
try {
  const opened = await call('lab','open',{map:'1v1-no-terrain',seed:1,viewport:{width:1000,height:760,deviceScaleFactor:1}});
  const sessionId = opened.sessionId;
  evidence.opened = opened;
  await call('lab','catalog',{sessionId,categories:['players','units']});
  await call('lab','time',{sessionId,control:{action:'pause'}});
  await call('lab','spawn',{sessionId,spawns:[
    {owner:1,kind:'tank',x:1958,y:2048,alias:'tank'},
    {owner:1,kind:'scout_car',x:2138,y:2048,alias:'scout'}
  ]});
  await call('lab','camera',{sessionId,camera:{action:'set',snapshot:{version:1,focus:{x:2048,y:2048},framingScale:2.5,boundsPolicy:'mapOverscroll'}}});
  await call('lab','select',{sessionId,refs:[]});
  evidence.still = await call('lab','screenshot',{sessionId,name:'scout-tank-scale-candidate',presentation:'clean',viewport:{width:1000,height:760,deviceScaleFactor:1},subjects:['tank','scout']});save();
  // Matching paths expose all body headings at the same camera scale.
  for (const [alias,cx] of [['tank',1958],['scout',2138]]) for(let i=0;i<33;i++) {
    const angle=-Math.PI/2+i*Math.PI/8;
    await call('lab','order',{sessionId,playerId:1,command:{c:'move',units:[alias],x:cx+Math.cos(angle)*55,y:2048+Math.sin(angle)*55,queued:i>0}});
  }
  evidence.capture = await call('lab','capture-fixed',{sessionId,name:'scout-tank-relative-scale',fps:15,frameCount:360,viewport:{width:1000,height:760,deviceScaleFactor:1}});save();
  evidence.export = await call('media','export',{artifactId:evidence.capture.artifactId,format:'webm',preset:'balanced'});save();
  evidence.publication = await call('media','publish',{artifactId:evidence.export.artifactId});save();
  console.log(JSON.stringify(evidence));
} finally { await call('lab','shutdown',{}); }
