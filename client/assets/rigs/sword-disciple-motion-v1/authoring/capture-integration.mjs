import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {runCli} from '../../../../../scripts/interact/cli.ts';
process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS='1';
process.env.RTS_INTERACT_MAP_TILT='35';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
let sessionId;
const call=async(namespace,name,input={})=>{
  const response=await runCli([namespace,name,JSON.stringify(namespace==='lab'&&sessionId&&name!=='shutdown'?{sessionId,...input}:input)]);
  if(!response.ok)throw Error(JSON.stringify(response.error));return response.result;
};
try {
  ({sessionId}=await call('lab','open',{viewport:{width:1000,height:700,deviceScaleFactor:1}}));
  await call('lab','catalog',{categories:['players','units']});
  await call('lab','time',{control:{action:'pause'}});
  await call('lab','spawn',{spawns:[{owner:1,kind:'warrior',factionId:'cultivators',x:1392,y:2000,alias:'runner'}]});
  await call('lab','camera',{camera:{action:'set',snapshot:{version:1,focus:{x:1552,y:1936},framingScale:1.8,boundsPolicy:'mapOverscroll'}}});
  const route=[['n',1392,1872],['ne',1488,1776],['e',1616,1776],['se',1712,1872],
    ['s',1712,2000],['sw',1616,2096],['w',1488,2096],['nw',1392,2000]];
  const clips=[];
  for(let i=0;i<route.length;i++) {
    const [heading,x,y]=route[i],before=await call('lab','inspect',{refs:['runner']});
    await call('lab','order',{playerId:1,command:{c:'move',units:['runner'],x,y}});
    await call('lab','time',{control:{action:'step',ticks:2}});
    const moving=await call('lab','inspect',{refs:['runner']});
    if(moving.entities[0].state!=='move')throw Error('Expected actual movement '+heading);
    const capture=await call('lab','capture-fixed',{name:'sword-motion-production-'+heading,fps:30,frameCount:99,
      visualStartMs:1000000+i*3300,viewport:{width:1000,height:700,deviceScaleFactor:1}});
    const after=await call('lab','inspect',{refs:['runner']});
    if(Math.hypot(after.entities[0].x-x,after.entities[0].y-y)>2)throw Error('Destination missed '+heading);
    if(Math.hypot(after.entities[0].x-before.entities[0].x,after.entities[0].y-before.entities[0].y)<120)
      throw Error('Insufficient authoritative translation '+heading);
    clips.push({heading,before:before.entities,moving:moving.entities,after:after.entities,capture});
    console.log(JSON.stringify({heading,artifactId:capture.artifactId,arrived:true}));
  }
  await call('lab','time',{control:{action:'resume'}});
  await new Promise(resolve=>setTimeout(resolve,800));
  await call('lab','time',{control:{action:'pause'}});
  const idle=await call('lab','screenshot',{name:'sword-motion-production-idle',subjects:['runner'],presentation:'clean',
    viewport:{width:1000,height:700,deviceScaleFactor:1}});
  if(idle.readiness.visualProfileId||idle.readiness.visualUnitOverrides.activeOverrides)throw Error('Unexpected review override');
  if(idle.readiness.renderErrors.length||idle.readiness.frameErrors.length||idle.readiness.missingTextureSubjectCount)
    throw Error('Production render readiness failed');
  const groups=[];
  for(let i=0;i<8;i+=4)groups.push(await call('media','compare',{artifacts:clips.slice(i,i+4).map(c=>c.capture.artifactId),
    labels:clips.slice(i,i+4).map(c=>c.heading.toUpperCase()+' - normal movement and settled idle'),layout:'concat',format:'webm',preset:'quality'}));
  const combined=await call('media','compare',{artifacts:groups.map(g=>g.artifactId),layout:'concat',format:'webm',preset:'quality',
    labels:['N NE E SE','S SW W NW']});
  const published=await call('media','publish',{artifactId:combined.artifactId});
  const report={scope:'Production integration verification; artwork approval recorded separately',
    visualProfileId:idle.readiness.visualProfileId,visualUnitOverrides:idle.readiness.visualUnitOverrides,
    renderErrors:idle.readiness.renderErrors,frameErrors:idle.readiness.frameErrors,
    missingTextureSubjectCount:idle.readiness.missingTextureSubjectCount,
    clips,idle:idle.preview,webm:published,cleanup:'Owned session/browser/server shut down in finally.'};
  fs.mkdirSync(path.join(root,'review'),{recursive:true});
  fs.writeFileSync(path.join(root,'review/integration-checks.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({idle:idle.preview,webm:published}));
}finally {
  if(sessionId)await call('lab','close');
  await call('lab','shutdown');
}
