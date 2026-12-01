import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PNG} from 'pngjs';
import {STRIPS} from '../../client/src/renderer/rigs/anti_tank_sixteen_review_metadata.js';
import {STRIP as PAIR} from '../../client/src/renderer/rigs/anti_tank_layered_candidate_metadata.js';
import {STRIP as CARDINAL} from '../../client/src/renderer/rigs/anti_tank_cardinal_candidate_metadata.js';
import {selectFrameStripPage} from '../../client/src/renderer/rigs/frame_strip_page_selection.js';
import {frameStripFrameIndex} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {scaleAntiTankStrip} from '../../client/src/renderer/rigs/anti_tank_visual_scale.js';
import {SETUP} from '../../client/src/protocol.js';

const pages=STRIPS.map(strip=>({strip:scaleAntiTankStrip(strip)})),entry={directionalPages:pages};
assert.equal(pages.length,4);
assert.equal(new Set(pages.map(p=>p.strip.imageVersion)).size,4,'each atlas page has its own texture cache identity');
for(let h=0;h<16;h++){
 const facing=-Math.PI/2+h*Math.PI/8,entity={facing,weaponFacing:facing,setupState:SETUP.DEPLOYED};
 const page=selectFrameStripPage(entry,entity),local=page.strip.supportWeaponHeadingIndices.indexOf(h);
 assert(local>=0);assert.equal(page.strip.worldScale,.375);
 assert.equal(frameStripFrameIndex(page.strip,entity,{}),4+local);
 for(const setupState of [SETUP.SETTING_UP,SETUP.TEARING_DOWN])for(let phase=0;phase<8;phase++){
  const e={...entity,facing:facing+Math.PI/8,weaponFacing:facing+Math.PI/4,setupState,setupFacing:facing};
  assert.equal(selectFrameStripPage(entry,e,{frameStripMoving:true}),page,'page follows setupFacing during transitions');
  assert.equal(frameStripFrameIndex(page.strip,e,{setupVisual:{frameProgress:(phase+.5)/8}}),8+local*8+phase);
 }
 for(let phase=0;phase<4;phase++){
  const c={recoilProgress:1,recoilPhase:(phase+.5)/4,recoilWeaponKind:'anti_tank_gun',frameStripMoving:true};
  const e={...entity,facing:facing+Math.PI/8};assert.equal(selectFrameStripPage(entry,e,c),page,'firing follows weaponFacing');
  assert.equal(frameStripFrameIndex(page.strip,e,c),40+local*4+phase);
 }
 assert.equal(frameStripFrameIndex(page.strip,{...entity,setupState:SETUP.PACKED},{}),local);
}
// Accepted painted pixels survive atlas pagination exactly; only the world-space
// wrapper changes their displayed size. No regeneration, resampling or mirroring.
const cache=new Map(),read=file=>{if(!cache.has(file))cache.set(file,PNG.sync.read(fs.readFileSync('client'+file)));return cache.get(file);};
for(const [heading,source,sd]of [[0,CARDINAL,0],[4,CARDINAL,1],[8,CARDINAL,2],[12,CARDINAL,3],[2,PAIR,0],[10,PAIR,1]]){
 const strip=STRIPS.find(s=>s.supportWeaponHeadingIndices.includes(heading)),d=strip.supportWeaponHeadingIndices.indexOf(heading),offset=(256-source.frameWidth)/2;
 const frames=[[d,sd],[4+d,source.directional.deployedStart+sd],...Array.from({length:8},(_,p)=>[8+d*8+p,source.directional.setupStart+sd*8+p]),...Array.from({length:4},(_,p)=>[40+d*4+p,source.directional.firingStart+sd*4+p])];
 for(const key of ['baseImage','paintImage']){
  const src=read(source.teamPaint[key]),dst=read(strip.teamPaint[key]);
  for(const [to,from]of frames)for(let y=0;y<source.frameHeight;y++){
   const a=((Math.floor(from/source.frameColumns)*source.frameHeight+y)*src.width+from%source.frameColumns*source.frameWidth)*4;
   const b=((Math.floor(to/strip.frameColumns)*256+y+offset)*dst.width+to%strip.frameColumns*256+offset)*4;
   assert(src.data.subarray(a,a+source.frameWidth*4).equals(dst.data.subarray(b,b+source.frameWidth*4)),'accepted pixels changed');
  }
 }
}
assert.equal(STRIPS.flatMap(s=>s.modelReferenceHeadings).length,10);
console.log('AT16 review: all headings/setup/recoil routes and exact preservation of six accepted painted directions passed');
