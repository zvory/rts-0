import fs from 'node:fs';
import { runCli } from '../interact/cli.ts';
process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS='1';
const progress={},checkpoint=()=>fs.writeFileSync('/tmp/mg-anatomical-capture-progress.json',JSON.stringify(progress,null,2));
async function call(name,input={}){const r=await runCli(['lab',name,JSON.stringify(input)]);if(!r.ok)throw Error(JSON.stringify(r));return r.result;}
try{
 const opened=await call('open',{map:'1v1-no-terrain',visualProfile:'mg-human-ne-sw',viewport:{width:1680,height:1000,deviceScaleFactor:1}}),sessionId=opened.sessionId,cmd=(n,input={})=>call(n,{sessionId,...input});
 await cmd('catalog',{categories:['players','units']});await cmd('time',{control:{action:'pause'}});
 const dist=125/Math.sqrt(2);
 await cmd('spawn',{spawns:[{owner:1,kind:'machine_gunner',x:2144,y:1888,alias:'ne'},{owner:1,kind:'machine_gunner',x:1856,y:1888,alias:'sw'},{owner:1,kind:'rifleman',x:2000,y:1888,alias:'rifleman'},{owner:2,kind:'worker',x:2144+dist,y:1888-dist,alias:'target-ne'},{owner:2,kind:'worker',x:1856-dist,y:1888+dist,alias:'target-sw'}]});
 await cmd('update',{updates:[{operation:'godMode',playerId:1,enabled:true},{operation:'godMode',playerId:2,enabled:true}]});
 await cmd('order',{playerId:1,command:{c:'holdPosition',units:['rifleman']}});await cmd('order',{playerId:2,command:{c:'holdPosition',units:['target-ne','target-sw']}});
 await cmd('camera',{camera:{action:'set',snapshot:{version:1,focus:{x:2000,y:1888},framingScale:3.3,boundsPolicy:'mapOverscroll'}}});await cmd('select',{refs:[]});
 const idle=await cmd('screenshot',{name:'mg-anatomical-standing-reference',presentation:'clean',subjects:['ne','sw','rifleman'],viewport:{width:1680,height:1000,deviceScaleFactor:1}});
 progress.idle=idle;checkpoint();const clips=[];progress.clips=clips;
 await cmd('order',{playerId:1,command:{c:'attack',units:['ne'],target:'target-ne'}});await cmd('order',{playerId:1,command:{c:'attack',units:['sw'],target:'target-sw'}});
 clips.push(await cmd('capture-fixed',{name:'mg-body-fit-lower-and-fire',fps:30,frameCount:120,viewport:{width:1680,height:1000,deviceScaleFactor:1}}));
 checkpoint();const firing=await cmd('screenshot',{name:'mg-anatomical-prone-comparison',presentation:'clean',subjects:['ne','sw','rifleman'],viewport:{width:1680,height:1000,deviceScaleFactor:1}}),firingState=await cmd('inspect',{refs:['ne','sw','rifleman']});
 progress.firing=firing;progress.firingState=firingState;checkpoint();await cmd('order',{playerId:1,command:{c:'move',units:['ne'],x:2048,y:1984}});await cmd('order',{playerId:1,command:{c:'move',units:['sw'],x:1952,y:1792}});
 clips.push(await cmd('capture-fixed',{name:'mg-body-fit-rise-change-direction-run',fps:30,frameCount:75,viewport:{width:1680,height:1000,deviceScaleFactor:1}}));
 checkpoint();await cmd('order',{playerId:1,command:{c:'holdPosition',units:['ne','sw']}});
 clips.push(await cmd('capture-fixed',{name:'mg-body-fit-lower-again',fps:30,frameCount:90,viewport:{width:1680,height:1000,deviceScaleFactor:1}}));
 checkpoint();const result=await runCli(['media','compare',JSON.stringify({artifacts:clips.map(c=>c.artifactId),labels:['Get down and fire - same actor size','Get up - reverse direction and run','Stop and set up again'],layout:'concat',format:'webm',preset:'quality',speed:.65,name:'mg-anatomical-landmark-review'})]);if(!result.ok)throw Error(JSON.stringify(result));
 const published=await runCli(['media','publish',JSON.stringify({artifactId:result.result.artifactId})]);if(!published.ok)throw Error(JSON.stringify(published));
 const output={recording:{...result.result,sourceClips:clips},published:published.result,idle,firing,firingState,appearanceApproved:false,scope:'NE/SW multi-point anatomical fit candidates; southwest standing reference unchanged; native setup/recovery and direction-changing movement; playback 0.65, gameplay timing unchanged'};
 fs.writeFileSync('client/assets/rigs/machine-gunner-c-ne-sw-v1/anatomical-preview.json',JSON.stringify(output,null,2));console.log(JSON.stringify({preview:published.result.preview,still:firing.preview,entities:firingState.entities,errors:firing.readiness.renderErrors}));
}finally{await call('shutdown');}
