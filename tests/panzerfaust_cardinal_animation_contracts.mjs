import assert from 'node:assert/strict';
import {panzerfaustCardinalFrame} from '../client/src/renderer/rigs/panzerfaust_cardinal_animation.js';
import {WEAPON_KIND} from '../client/src/protocol.js';
for(let d=0;d<4;d++){
 const entity={kind:'panzerfaust',state:'idle',panzerfaustLoaded:true,facing:Math.PI/2+d*Math.PI/2},instance={};
 assert.equal(panzerfaustCardinalFrame(instance,entity,{now:0}),d*15);
 const running=Array.from({length:4},(_,p)=>panzerfaustCardinalFrame(instance,{...entity,state:'move'},{now:p*180,frameStripMoving:true}));
 assert.equal(new Set(running).size,4,'gait must have four distinct phases');
 for(let render=0;render<24;render++)assert.equal(panzerfaustCardinalFrame(instance,{...entity,state:'move'},{now:render*4,frameStripMoving:false}),d*15,'snapshot-aware stopped signal outranks stale move state');
 for(const p of[0,.25,.5,.99])assert.equal(panzerfaustCardinalFrame(instance,{...entity,state:'move',panzerfaustWindupProgress:p},{frameStripMoving:true}),d*15+9+Math.floor(p*4),'launcher windup outranks movement');
 assert.equal(panzerfaustCardinalFrame(instance,{...entity,panzerfaustLoaded:false},{recoilProgress:1,recoilPhase:.1,recoilWeaponKind:WEAPON_KIND.PANZERFAUST_LOADED_SHOT}),d*15+13,'release retains loaded sequence after authoritative ammo consumption');
 assert.equal(panzerfaustCardinalFrame(instance,{...entity,panzerfaustLoaded:false},{recoilProgress:.5,recoilPhase:.7,recoilWeaponKind:WEAPON_KIND.PANZERFAUST_LOADED_SHOT}),d*15+14,'recovery stays visible before spent loadout');
 assert.equal(panzerfaustCardinalFrame(instance,{...entity,panzerfaustLoaded:false},{recoilProgress:0}),60+d*9,'spent unit keeps its own uniform and has no launcher');
 for(const loaded of[true,false]){
  const e={...entity,panzerfaustLoaded:loaded,targetId:123},s={},base=loaded?d*15:60+d*9;
  assert.equal(panzerfaustCardinalFrame(s,e,{now:1000}),base+5);
  assert.equal(panzerfaustCardinalFrame(s,e,{now:1200}),base+6);
  assert.equal(panzerfaustCardinalFrame(s,e,{now:1400}),base+6,'do not re-raise between shots');
  assert.equal(panzerfaustCardinalFrame(s,e,{recoilProgress:1,recoilPhase:.1,recoilWeaponKind:WEAPON_KIND.RIFLEMAN_RIFLE}),base+7);
  assert.equal(panzerfaustCardinalFrame(s,e,{recoilProgress:.5,recoilPhase:.6,recoilWeaponKind:WEAPON_KIND.RIFLEMAN_RIFLE}),base+8);
 }
}
console.log('Panzerfaust cardinal animation: four headings, gait, snapshot movement, windup priority, spent recovery and rifle cycle passed');

// Trench readiness uses the rifle even while the launcher is still loaded.
for (let d = 0; d < 4; d++) {
 for (const loaded of [true, false]) {
  const entity = {state:"idle", facing:Math.PI/2+d*Math.PI/2, panzerfaustLoaded:loaded};
  const base = loaded ? d*15 : 60+d*9;
  assert.equal(panzerfaustCardinalFrame({strip:{}}, entity, {occupiedTrench:true}), base+6);
  assert.equal(panzerfaustCardinalFrame({strip:{}}, entity, {occupiedTrench:true,frameStripMoving:true}), base+6);
  assert.equal(panzerfaustCardinalFrame({strip:{}}, {...entity,panzerfaustWindupProgress:0.5}, {occupiedTrench:true}), d*15+11);
 }
}
