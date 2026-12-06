import fs from 'node:fs';
import {runCli} from '../../../../../scripts/interact/cli.ts';
process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS='1';
let sid;
const command=async(namespace,name,input={})=>{const response=await runCli([namespace,name,JSON.stringify(input)]);if(!response.ok)throw Error(JSON.stringify(response.error));return response.result;};
const clips=[];let finished;
try{
 ({sessionId:sid}=await command('lab','open',{visualProfile:'sword-disciple-eight-candidate',viewport:{width:1000,height:700,deviceScaleFactor:1}}));
 await command('lab','catalog',{sessionId:sid,categories:['players','units']});
 await command('lab','time',{sessionId:sid,control:{action:'pause'}});
 await command('lab','spawn',{sessionId:sid,spawns:[{owner:1,kind:'warrior',x:2000,y:1904,alias:'candidate'},{owner:1,kind:'wind_adept',x:1900,y:1870,alias:'old-sword'},{owner:1,kind:'bow_novice',x:1900,y:2010,alias:'bow'},{owner:1,kind:'rifleman',x:2116,y:2042,alias:'rifle'}]});
 await command('lab','camera',{sessionId:sid,camera:{action:'set',snapshot:{version:1,focus:{x:2016,y:1930},framingScale:1.8,boundsPolicy:'mapOverscroll'}}});
 for(const [heading,x,y]of [['ne',2032,1872],['se',2064,1904],['sw',2032,1936],['nw',2000,1904]]){
  await command('lab','order',{sessionId:sid,playerId:1,command:{c:'move',units:['candidate'],x,y}});
  await command('lab','time',{sessionId:sid,control:{action:'step',ticks:2}});
  const moving=await command('lab','inspect',{sessionId:sid,refs:['candidate']});if(moving.entities[0].state!=='move')throw Error('Expected running pose for '+heading+' '+JSON.stringify(moving.entities));
  const capture=await command('lab','capture-fixed',{sessionId:sid,name:'sword-disciple-'+heading,fps:30,frameCount:90,viewport:{width:1000,height:700,deviceScaleFactor:1}});
  const check=await command('lab','inspect',{sessionId:sid,refs:['candidate']});
  if(Math.hypot(check.entities[0].x-x,check.entities[0].y-y)>2)throw Error('Did not reach '+heading+' destination '+JSON.stringify(check.entities));
  clips.push({moving:moving.entities,heading,artifactId:capture.artifactId,preview:capture.preview,inspection:check.entities});
  console.log(JSON.stringify({heading,artifactId:capture.artifactId,frameCount:capture.frameCount,inspection:check.entities}));
 }
 const combined=await command('media','compare',{artifacts:clips.map(c=>c.artifactId),layout:'concat',labels:['NE - one run pose then standing','SE - one run pose then standing','SW - one run pose then standing','NW - one run pose then standing']});
 const webm=await command('media','export',{artifactId:combined.artifactId,format:'webm',preset:'quality'});
 finished=await command('media','publish',{artifactId:webm.artifactId});
 fs.writeFileSync('client/assets/rigs/sword-disciple-eight-candidate-v1/review/game-capture.json',JSON.stringify({status:'local-review-only',camera:'Actual experimental game renderer at 55-degree camera; 1.8 framingScale; DPR1',sequence:'NE, SE, SW, NW: each single running-pose hold while moving, then stationary guard',clips,combined,webm,published:finished},null,2));
 console.log(JSON.stringify({finished}));
}finally{await command('lab','close',{sessionId:sid});await command('lab','shutdown');}
