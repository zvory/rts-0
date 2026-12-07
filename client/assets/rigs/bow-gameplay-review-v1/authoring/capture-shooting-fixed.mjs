import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import{runCli}from'../../../../../scripts/interact/cli.ts';import{MediaStore}from'../../../../../scripts/interact/media_store.ts';
const command=async(ns,name,input={})=>{const r=await runCli([ns,name,JSON.stringify(input)]);if(!r.ok)throw Error(JSON.stringify(r.error));return r.result;};const movementFile = process.argv[2];
if (!movementFile) throw new Error('Pass the movement-fixed.json path printed by capture-fixed.mjs');
const movement = JSON.parse(fs.readFileSync(movementFile, 'utf8'));
if (typeof movement?.artifactId !== 'string' || !movement.artifactId) {
  throw new Error('Movement capture metadata must contain an artifactId');
}
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bow-gameplay-review-'));
console.log('Capture output: ' + root);
let sid;
try{
 ({sessionId:sid}=await command('lab','open',{visualProfile:'bow-gameplay-review',viewport:{width:1280,height:800,deviceScaleFactor:1}}));await command('lab','catalog',{sessionId:sid,categories:['players','units']});await command('lab','time',{sessionId:sid,control:{action:'pause'}});
 await command('lab','spawn',{sessionId:sid,spawns:[...[-40,0,40].map((dy,i)=>({owner:1,kind:'bow_novice',x:1800,y:1750+dy,alias:'bow'+i})),...[-40,0,40].map((dy,i)=>({owner:2,kind:'warrior',x:1982,y:1750+dy,alias:'target'+i}))]});
 await command('lab','order',{sessionId:sid,playerId:2,command:{c:'holdPosition',units:['target0','target1','target2']}});
 for(let i=0;i<3;i++)await command('lab','order',{sessionId:sid,playerId:1,command:{c:'attack',units:['bow'+i],target:'target'+i}});
 await command('lab','camera',{sessionId:sid,camera:{action:'set',snapshot:{version:1,focus:{x:1890,y:1745},framingScale:3,boundsPolicy:'mapOverscroll'}}});
 const before=await command('lab','inspect',{sessionId:sid,refs:['bow0','bow1','bow2','target0','target1','target2']});
 const shooting=await command('lab','capture-fixed',{sessionId:sid,name:'bow-shooting-fixed',fps:30,frameCount:180,visualStartMs:1000000,viewport:{width:1280,height:800,deviceScaleFactor:1}});fs.writeFileSync(root+'/shooting-fixed.json',JSON.stringify(shooting,null,2));console.log('SHOOTING '+JSON.stringify({artifactId:shooting.artifactId,frameSummary:shooting.frameSummary,probe:shooting.probe}));
 const after=await command('lab','inspect',{sessionId:sid,refs:['bow0','bow1','bow2','target0','target1','target2']});fs.writeFileSync(root+'/fixed-shooting-authoritative.json',JSON.stringify({before,after},null,2));
 const still=await command('lab','screenshot',{sessionId:sid,name:'bow-fixed-draw-and-damage',presentation:'clean',subjects:['bow0','bow1','bow2','target0','target1','target2'],viewport:{width:1280,height:800,deviceScaleFactor:1}});fs.writeFileSync(root+'/fixed-firing-still.json',JSON.stringify(still,null,2));
 const combined=await command('media','compare',{artifacts:[movement.artifactId,shooting.artifactId],layout:'concat',format:'webm',preset:'quality',labels:['BOW DISCIPLES - MOVEMENT AND TURNING','FULL-DRAW HOLD - REAL ARROWS AND DAMAGE']});fs.writeFileSync(root+'/fixed-webm.json',JSON.stringify(combined,null,2));
 const published=await command('media','publish',{artifactId:combined.artifactId});fs.writeFileSync(root+'/fixed-published.json',JSON.stringify(published,null,2));const store=new MediaStore();fs.copyFileSync(store.file(store.read(combined.artifactId)),root+'/bow-running-and-shooting-fixed.webm');console.log('FINAL '+JSON.stringify({published,still:still.preview}));
}finally{if(sid)await command('lab','close',{sessionId:sid});}
