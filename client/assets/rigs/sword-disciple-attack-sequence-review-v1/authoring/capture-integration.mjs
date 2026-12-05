import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {runCli} from '../../../../../scripts/interact/cli.ts';
process.env.RTS_INTERACT_EXPERIMENTAL_GRAPHICS='1';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
let sessionId;
const call=async(namespace,name,input={})=>{
  const response=await runCli([namespace,name,JSON.stringify(namespace==='lab'&&sessionId&&name!=='shutdown'?{sessionId,...input}:input)]);
  if(!response.ok)throw Error(JSON.stringify(response.error));return response.result;
};
try {
  ({sessionId}=await call('lab','open',{viewport:{width:1200,height:850,deviceScaleFactor:1}}));
  await call('lab','catalog',{categories:['players','units','buildings','abilities']});
  await call('lab','time',{control:{action:'pause'}});
  const headings=['n','ne','e','se','s','sw','w','nw'];
  const actors=headings.map((heading,i)=>{
    const angle=-Math.PI/2+i*Math.PI/4;
    return {alias:heading+'-disciple',heading,x:1680+(i%4)*128,y:1744+Math.floor(i/4)*192,
      dx:Math.cos(angle)*32,dy:Math.sin(angle)*32};
  });
  await call('lab','spawn',{spawns:[...actors.map(a=>({owner:1,kind:'warrior',factionId:'cultivators',
    x:a.x-a.dx,y:a.y-a.dy,alias:a.alias})),{owner:1,kind:'shop',factionId:'cultivators',x:2192,y:2144,alias:'shop'}]});
  await call('lab','update',{updates:[{operation:'resources',playerId:1,steel:10000,oil:10000},
    {operation:'godMode',playerId:1,enabled:true},{operation:'godMode',playerId:2,enabled:true}]});
  for(const a of actors)await call('lab','order',{playerId:1,command:{c:'move',units:[a.alias],x:a.x,y:a.y}});
  for(const ability of ['regen','armorTreasure'])await call('lab','order',{playerId:1,
    command:{c:'useAbility',units:['shop'],ability,targetId:'s-disciple'}});
  await call('lab','time',{control:{action:'step',ticks:100}});
  await call('lab','camera',{camera:{action:'set',snapshot:{version:1,focus:{x:1872,y:1840},framingScale:2.2,boundsPolicy:'mapOverscroll'}}});
  await call('lab','select',{refs:[]});
  await call('lab','time',{control:{action:'resume',speed:1}});
  await new Promise(resolve=>setTimeout(resolve,800));
  await call('lab','time',{control:{action:'pause'}});
  const before=await call('lab','inspect',{refs:actors.map(a=>a.alias)});
  for(const a of actors){const e=before.entities.find(e=>e.alias===a.alias);if(!e||e.state!=='idle'||Math.hypot(e.x-a.x,e.y-a.y)>2)throw Error('Initial idle arrangement failed '+a.alias);}
  const idle=await call('lab','screenshot',{name:'sword-sequence-production-idle',presentation:'clean',
    viewport:{width:1200,height:850,deviceScaleFactor:1},subjects:actors.map(a=>a.alias)});
  if(idle.readiness.visualProfileId||idle.readiness.visualUnitOverrides.activeOverrides)throw Error('Unexpected visual override');
  await call('lab','spawn',{spawns:actors.map(a=>({owner:2,kind:'worker',x:a.x+a.dx,y:a.y+a.dy,alias:a.heading+'-target'}))});
  for(const a of actors)await call('lab','order',{playerId:1,command:{c:'attack',units:[a.alias],target:a.heading+'-target'}});
  const combat=await call('lab','capture-fixed',{name:'sword-sequence-production-combat',fps:30,frameCount:30,
    viewport:{width:1200,height:850,deviceScaleFactor:1}});
  const after=await call('lab','inspect',{refs:actors.map(a=>a.alias)});
  if(after.entities.some(e=>e.activity!=='engaging'||!e.targetId))throw Error('Expected all eight actual engagements');
  const exported=await call('media','export',{artifactId:combat.artifactId,format:'webm',preset:'quality'});
  const published=await call('media','publish',{artifactId:exported.artifactId});
  const report={purpose:'Profile-free Experimental Graphics integration verification; artwork approval is separate in approval.json',
    headingOrder:headings,requestedActors:actors,before:before.entities,after:after.entities,
    visualProfileId:idle.readiness.visualProfileId,visualUnitOverrides:idle.readiness.visualUnitOverrides,
    renderErrors:idle.readiness.renderErrors,frameErrors:idle.readiness.frameErrors,
    missingTextureSubjectCount:idle.readiness.missingTextureSubjectCount,idle:idle.preview,
    combat,webm:published,notes:'Eight real attack orders, unchanged idle/run baseline, two genuine Shop items on the south-facing carrier. Review forced-frame hooks are not used.'};
  fs.writeFileSync(path.join(root,'review/integration-checks.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({sessionId,idle:idle.preview,combat,webm:published}));
}finally {
  if(sessionId)await call('lab','close');
  await call('lab','shutdown');
}
