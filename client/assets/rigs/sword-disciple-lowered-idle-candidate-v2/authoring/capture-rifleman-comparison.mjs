import fs from 'node:fs';import {runCli}from'../../../../../scripts/interact/cli.ts';process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS='1';let sid;
const command=async(namespace,name,input={})=>{const r=await runCli([namespace,name,JSON.stringify(input)]);if(!r.ok)throw Error(JSON.stringify(r.error));return r.result;};
try{
 ({sessionId:sid}=await command('lab','open',{viewport:{width:1100,height:800,deviceScaleFactor:1}}));await command('lab','catalog',{sessionId:sid,categories:['players','units']});await command('lab','time',{sessionId:sid,control:{action:'pause'}});
 const groups=[['ne',1808,1744,32,-32],['se',2000,1744,32,32],['sw',1808,1936,-32,32],['nw',2000,1936,-32,-32]],spawns=[],targets=[];
 for(const [heading,x,y,dx,dy]of groups)for(const[kind,offset,label]of [['warrior',0,'disciple'],['rifleman',64,'rifleman']]){const alias=heading+'-'+label;spawns.push({owner:1,kind,x:x+offset-dx,y:y-dy,alias});targets.push({alias,x:x+offset,y,heading});}
 await command('lab','spawn',{sessionId:sid,spawns});for(const t of targets)await command('lab','order',{sessionId:sid,playerId:1,command:{c:'move',units:[t.alias],x:t.x,y:t.y}});await command('lab','time',{sessionId:sid,control:{action:'step',ticks:90}});
 const check=await command('lab','inspect',{sessionId:sid,refs:targets.map(t=>t.alias)});for(const t of targets){const e=check.entities.find(e=>e.alias===t.alias);if(!e||e.state!=='idle'||Math.hypot(e.x-t.x,e.y-t.y)>2)throw Error('Not at idle comparison destination '+JSON.stringify({target:t,entity:e}));}
 await command('lab','camera',{sessionId:sid,camera:{action:'set',snapshot:{version:1,focus:{x:1936,y:1840},framingScale:2.5,boundsPolicy:'mapOverscroll'}}});
 await command('lab','time',{sessionId:sid,control:{action:'resume',speed:1}});await new Promise(resolve=>setTimeout(resolve,1200));await command('lab','time',{sessionId:sid,control:{action:'pause'}});
 const shot=await command('lab','screenshot',{sessionId:sid,name:'sword-disciple-rifleman-matched-headings',presentation:'clean',viewport:{width:1100,height:800,deviceScaleFactor:1},subjects:targets.map(t=>t.alias)});
 fs.writeFileSync('client/assets/rigs/sword-disciple-lowered-idle-candidate-v2/review/rifleman-comparison.json',JSON.stringify({layout:'2x2 heading groups: NE SE / SW NW; disciple left, rifleman right in each group',sameTeam:true,sameGroundDepthWithinEachPair:true,targets,inspection:check.entities,preview:shot.preview},null,2));console.log(JSON.stringify({preview:shot.preview}));
}finally{if(sid)await command('lab','close',{sessionId:sid});await command('lab','shutdown');}
