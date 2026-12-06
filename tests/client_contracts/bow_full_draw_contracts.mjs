import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {getVisualProfile} from '../../client/src/visual_profiles.js';
import {STRIP} from '../../client/src/renderer/rigs/bow_disciple_full_draw_metadata.js';
import {frameStripFrameIndex,frameStripSpriteOffset} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {isDirectionalInfantryStrip,infantryGroundAnchor} from '../../client/src/renderer/rigs/infantry_ground_alignment.js';
import {_ringRadius} from '../../client/src/renderer/entities.js';
import {directionalInfantryGroundOffset} from '../../client/src/config.js';
import {frameStripShadowOverrides} from '../../client/src/renderer/frame_strip_shadow_overrides.js';
import {createLiveFrameStrips} from '../../client/src/renderer/rigs/frame_strip_routing.js';
const root=new URL('../../client/assets/rigs/bow-disciple-full-draw-v1/',import.meta.url);
const approval=JSON.parse(fs.readFileSync(new URL('approval.json',root)));
assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL(approval.source,root))).digest('hex'),approval.sourceSha256,'approved raw pixels remain immutable');
assert.equal(getVisualProfile('bow-full-draw-cardinal').frameStripOverrides[0].strip,STRIP);
assert.notEqual(createLiveFrameStrips().get('bow_novice'),STRIP,'Lab hold never replaces production family');
assert(isDirectionalInfantryStrip(STRIP));
assert(!isDirectionalInfantryStrip({...STRIP,bowDiscipleGroundAlignment:false}),'grounding requires explicit Lab family opt-in');
const entity={id:1,kind:'bow_novice',x:400,y:300,state:'idle'};
const ring=_ringRadius.call({_map:{},_experimentalRiflemanFrameStrip:()=>null},entity);
assert.equal(directionalInfantryGroundOffset(entity),0,'generic normal-match bow/shadow callers remain at their original anchor');
assert.equal(infantryGroundAnchor(entity).y,entity.y,'normal bow anchor remains unchanged without explicit strip context');
assert(Math.abs(infantryGroundAnchor(entity,{},STRIP).y-(entity.y+ring.cy+ring.ry))<1e-9,'opted-in Lab bow body anchor meets existing oval bottom');
for(let d=0;d<4;d++){
 const e={...entity,facing:-Math.PI/2+d*Math.PI/2,weaponFacing:-Math.PI/2+d*Math.PI/2};
 for(const moving of [false,true])for(const now of [0,100,1000])assert.equal(frameStripFrameIndex(STRIP,e,{now,frameStripMoving:moving},{}),d,'only four static directional holds are selected');
 const b=STRIP.poseGeometry.frameBounds[d],offset=frameStripSpriteOffset(STRIP,d);
 assert(Math.abs((b.y+b.height-STRIP.frameHeight*STRIP.anchorY)*STRIP.worldScale+offset.y)<1e-9,'visible lower edge locks to body ground anchor');
}
assert.equal(infantryGroundAnchor(entity,{occupiedTrench:true},STRIP).y,entity.y,'trench alignment remains separate');
assert.equal(STRIP.suppressNativeShadow,true,'no unrelated shadow proxy claims a drawn bow silhouette');
const shadowRenderer = { _rigRenderContextFor: () => ({}) };
const shadowOverrides = new Map([['bow_novice', { strip: STRIP }]]);
assert.deepEqual(frameStripShadowOverrides(shadowRenderer, [entity], shadowOverrides).get(entity.id)?.volumes, [],
  'Lab hold suppresses the default projected proxy');
assert.equal(frameStripShadowOverrides(shadowRenderer, [entity], new Map()).has(entity.id), false,
  'normal Bow Disciple keeps the default projected proxy');
console.log('Bow full draw: immutable approval source, Lab isolation, four static headings and oval-bottom grounding passed.');
