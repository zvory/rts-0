import assert from 'node:assert/strict';
import {PANZERFAUST_COMBINED_PAGES as strips} from '../client/src/renderer/rigs/panzerfaust_combined_review.js';
import {selectPanzerfaustPage,panzerfaustLocalDirection,panzerfaustCardinalFrame} from '../client/src/renderer/rigs/panzerfaust_cardinal_animation.js';
const family={directionalPages:strips.map(strip=>({strip,texture:{}}))};
for(let h=0;h<16;h++){
 const e={state:'move',panzerfaustLoaded:true,facing:Math.PI/2+h*Math.PI/8};
 const context={frameStripMoving:true,now:0},page=selectPanzerfaustPage(family,e,context);
 assert.ok(page,'Intermediate heading must stay in combined family');
 const d=panzerfaustLocalDirection(page.strip,e,context);
 if(h%2===0){assert.equal(page.strip.panzerfaustHeadingIndices[d],h);assert.equal(page.strip,strips[h%4===0?0:1]);}
 assert.equal(panzerfaustCardinalFrame({strip:page.strip},e,context),d*15+1);
 assert.equal(page.strip.worldScale,.5);
 const aiming={...e,weaponFacing:e.facing+Math.PI/4,panzerfaustWindupProgress:.5};
 const expected=selectPanzerfaustPage(family,{state:'idle',facing:aiming.weaponFacing});
 assert.equal(selectPanzerfaustPage(family,aiming,context),expected);
}
assert.equal(new Set(strips.map(s=>s.panzerfaustFamilyId)).size,1);
console.log('Combined Panzerfaust: cardinal/diagonal source selection, intermediate fallback, windup and shared sampling passed');

// Normal experimental presentation must use the exact reviewed family, including
// after ammunition consumption, and wait for both atlas pages to be ready.
const {_experimentalRiflemanFrameStrip:route}=await import('../client/src/renderer/experimental_graphics.js');
let ready=false;
const renderer={_experimentalGraphicsEnabled:true,_visualFrameStripTextureFor(key,strip){return strip===strips[1]&&!ready?null:{page:strip.imageVersion};}};
const south={kind:'panzerfaust',panzerfaustLoaded:true,state:'idle',facing:Math.PI/2};
assert.equal(route.call(renderer,south),null,'an incomplete family must not become live');
ready=true;
for(let h=0;h<16;h++){
 const e={...south,state:'move',facing:Math.PI/2+h*Math.PI/8};
 const context={frameStripMoving:true};
 const actual=route.call(renderer,e,context),expected=selectPanzerfaustPage(family,e,context);
 assert.equal(actual.strip,expected.strip,'normal route must match the approved Lab');
 assert.equal(route.call(renderer,{...e,panzerfaustLoaded:false},context).strip,actual.strip,'spent loadout keeps the same family');
}
renderer._experimentalGraphicsEnabled=false;
assert.equal(route.call(renderer,south),null,'default graphics remain unchanged');
console.log('Approved Panzerfaust normal routing: identical Lab pages, both-page readiness, spent loadout and opt-out passed');
