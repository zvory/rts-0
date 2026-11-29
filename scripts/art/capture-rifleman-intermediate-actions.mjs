import fs from 'node:fs';import {runCli} from '../interact/cli.ts';process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS='1';
async function call(ns,name,input={}){const r=await runCli([ns,name,JSON.stringify(input)]);if(!r.ok)throw Error(JSON.stringify(r));return r.result;}
const aliases=['alpha','bravo','charlie'],positions=[{x:1840,y:1904},{x:2000,y:1904},{x:2160,y:1904}],directionNames=[['nne','ene','ese'],['sse','ssw','wsw'],['wnw','nnw','nne']],angles={nne:-3*Math.PI/8,ene:-Math.PI/8,ese:Math.PI/8,sse:3*Math.PI/8,ssw:5*Math.PI/8,wsw:7*Math.PI/8,wnw:9*Math.PI/8,nnw:11*Math.PI/8},directions=directionNames.map(names=>names.map(name=>[Math.cos(angles[name]),Math.sin(angles[name])])),ordersAtFrames=[],updatesAtFrames=[],targetSpawns=[],plan=[];
for(let phase=0;phase<3;phase++){
 const start=18+phase*150,targets=[];
 for(let i=0;i<3;i++){
  const [dx,dy]=directions[phase][i],length=Math.hypot(dx,dy),p=positions[i];p.x+=dx*40;p.y+=dy*40;
  ordersAtFrames.push({frame:start,playerId:1,command:{c:'move',units:[aliases[i]],x:p.x,y:p.y}});
  const alias=`target-${phase}-${i}`,x=p.x+dx/length*144,y=p.y+dy/length*144;
  targetSpawns.push({owner:1,kind:'worker',x,y,alias});targets.push(alias);plan.push({phase,heading:directionNames[phase][i],unit:aliases[i],bearing:[dx,dy],stop:{...p},target:alias,targetPosition:{x,y}});
 }
 ordersAtFrames.push({frame:start+27,playerId:1,command:{c:'holdPosition',units:aliases}});
 updatesAtFrames.push({frame:start+90,updates:targets.map(entity=>({operation:'owner',entity,owner:2}))});
 ordersAtFrames.push({frame:start+90,playerId:2,command:{c:'holdPosition',units:targets}});
 for(let i=0;i<3;i++)ordersAtFrames.push({frame:start+90,playerId:1,command:{c:'attack',units:[aliases[i]],target:targets[i]}});
 updatesAtFrames.push({frame:start+150,updates:targets.map(entity=>({operation:'owner',entity,owner:1}))});
}
ordersAtFrames.push({frame:468,playerId:1,command:{c:'holdPosition',units:aliases}});
let capture,still;try{
 const {sessionId}=await call('lab','open',{map:'1v1-no-terrain',visualProfile:'rifleman-intermediate-playtest',viewport:{width:1680,height:840,deviceScaleFactor:1}}),cmd=(name,input={})=>call('lab',name,{sessionId,...input});
 await cmd('catalog',{categories:['players','units']});await cmd('time',{control:{action:'pause'}});
 await cmd('spawn',{spawns:[{owner:1,kind:'rifleman',x:1840,y:1904,alias:'alpha'},{owner:1,kind:'rifleman',x:2000,y:1904,alias:'bravo'},{owner:1,kind:'rifleman',x:2160,y:1904,alias:'charlie'},...targetSpawns]});
 await cmd('update',{updates:[{operation:'godMode',playerId:1,enabled:true},{operation:'godMode',playerId:2,enabled:true}]});
 await cmd('order',{playerId:1,command:{c:'holdPosition',units:[...aliases,...targetSpawns.map(t=>t.alias)]}});await cmd('time',{control:{action:'step',ticks:2}});
 await cmd('camera',{camera:{action:'set',snapshot:{version:1,focus:{x:2000,y:1900},framingScale:4,boundsPolicy:'mapOverscroll'}}});
 capture=await cmd('capture-fixed',{name:'rifleman-three-intermediate-actions',fps:30,frameCount:480,visualStartMs:100000,ordersAtFrames,updatesAtFrames,viewport:{width:1680,height:840,deviceScaleFactor:1}});
 const finalState=await cmd('inspect',{refs:aliases});still=await cmd('screenshot',{name:'rifleman-three-intermediate-actions',viewport:{width:1680,height:840,deviceScaleFactor:1},subjects:aliases});
 fs.writeFileSync('/tmp/rifleman-intermediate-actions-capture.json',JSON.stringify({capture,still,finalState,plan,ordersAtFrames,updatesAtFrames}));console.log(JSON.stringify({artifactId:capture.artifactId,frames:capture.frameSummary,preview:capture.preview,still:still.preview,errors:still.readiness.renderErrors,finalUnits:finalState.entities}));
}finally{await call('lab','shutdown');}
