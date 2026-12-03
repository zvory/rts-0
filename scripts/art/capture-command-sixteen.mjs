import fs from 'node:fs';
import {PNG} from 'pngjs';
import {runCli} from '../interact/cli.ts';
const dest='target/art-review/command-sixteen';fs.mkdirSync(dest,{recursive:true});
const call=async(name,input={})=>{const r=await runCli(['lab',name,JSON.stringify(input)]);if(!r.ok)throw Error(name+': '+JSON.stringify(r.error));return r.result;};
const opened=await call('open',{map:'1v1-no-terrain',seed:1,visualProfile:'command-sixteen-review',viewport:{width:1000,height:760,deviceScaleFactor:1}}),sessionId=opened.sessionId;
await call('catalog',{sessionId,categories:['players','units']});
await call('time',{sessionId,control:{action:'pause'}});
// A fresh session can be arranged entirely by the normal authoritative Lab bridge.
const existing=await call('inspect',{sessionId,limit:100});
if(!existing.entities?.some(e=>e.kind==='command_car')){
 // Aliases may already exist in a recovered scene; caller's exported fixture is preferred below.
 if(!process.env.COMMAND_CAPTURE_EXISTING)await call('spawn',{sessionId,spawns:[{owner:1,kind:'command_car',x:2000,y:1900,alias:'command'},{owner:1,kind:'scout_car',x:2080,y:1900,alias:'scout'}]});
}
await call('camera',{sessionId,camera:{action:'set',snapshot:{version:1,focus:{x:2000,y:1900},framingScale:3.2,boundsPolicy:'mapOverscroll'}}});
const exported=await call('export',{sessionId,kind:'setup',name:'Command sixteen fixed anchor'});
const fixture=JSON.parse(fs.readFileSync(exported.path));
const checkpoint=JSON.parse(fixture.checkpointPayload);
const command=checkpoint.entities.entities.find(e=>e.kind==='CommandCar'),scout=checkpoint.entities.entities.find(e=>e.kind==='ScoutCar');
if(!command||!scout)throw Error('Missing comparison pair');
await call('select',{sessionId,refs:[command.id]});
const board=new PNG({width:2000,height:1200}),evidence={opened,frames:[]};
for(let i=0;i<16;i++){
 const angle=-Math.PI/2+i*Math.PI/8;command.movement.facing=angle;scout.movement.facing=angle;
 if(scout.combat)for(const k of ['weapon_facing','desired_weapon_facing','commander_facing'])scout.combat[k]=angle;
 fixture.checkpointPayload=JSON.stringify(checkpoint);fs.writeFileSync(exported.path,JSON.stringify(fixture));
 await call('import',{sessionId,kind:'setup',path:exported.path});
 await call('select',{sessionId,refs:[command.id]});
 const capture=await call('screenshot',{sessionId,name:`command-sixteen-${i}`,presentation:'clean',viewport:{width:1000,height:760,deviceScaleFactor:1},subjects:[command.id,scout.id]});
 if(capture.readiness.frameErrors.length||capture.readiness.missingTextureSubjectCount)throw Error('Invalid renderer capture');
 const bytes=capture.preview.localPath?fs.readFileSync(capture.preview.localPath):Buffer.from(await(await fetch(capture.preview.url)).arrayBuffer());
 fs.writeFileSync(`${dest}/heading-${i}.png`,bytes);
 // Each crop uses identical state/camera and world anchor; comparison Scout stays alongside.
 PNG.bitblt(PNG.sync.read(bytes),board,350,240,500,300,i%4*500,Math.floor(i/4)*300);
 evidence.frames.push({direction:i,angle,capture});
 fs.writeFileSync(`${dest}/evidence.json`,JSON.stringify(evidence,null,2));
 console.log(`Captured heading ${i}`);
}
fs.writeFileSync(`${dest}/fixed-anchor-headings.png`,PNG.sync.write(board));
console.log(JSON.stringify({sessionId,contactSheet:dest+'/fixed-anchor-headings.png',headings:16}));
