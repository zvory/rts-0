import { Renderer } from '../../client/src/renderer/index.js';
import { selectFrameStripPage } from '../../client/src/renderer/rigs/frame_strip_page_selection.js';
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

const gameplay = getVisualProfile('bow-gameplay-review').frameStripOverrides;
const previewRenderer = {
  _visualFrameStripTextureFor: () => ({}),
  _recordRenderDiagnostic: () => {},
  _rigRenderContextFor: () => ({}),
  _frameStripMovementVisual: () => ({ moving: false }),
};
const preview = Renderer.prototype._resolveVisualFrameStripOverrides.call(previewRenderer, gameplay);
const entry = preview.get(entity.kind);
assert.equal(entry.directionalPages.length, 2);
const [locomotion, draw] = entry.directionalPages;
assert.equal(draw.strip.image, STRIP.image, 'the mixed preview reuses the approved draw atlas');
assert.notEqual(createLiveFrameStrips().get(entity.kind), locomotion.strip);
for (let direction = 0; direction < 4; direction++) {
  const facing = -Math.PI / 2 + direction * Math.PI / 2;
  const idle = { ...entity, facing };
  const attack = { ...idle, state: 'attack', targetId: 99, weaponFacing: facing + Math.PI / 2 };
  assert.equal(selectFrameStripPage(entry, idle), locomotion);
  assert.equal(frameStripFrameIndex(locomotion.strip, idle), direction);
  const moving = { frameStripMoving: true };
  assert.equal(selectFrameStripPage(entry, attack, moving), locomotion);
  assert.equal(frameStripFrameIndex(locomotion.strip, attack, moving), 4 + direction);
  assert.equal(selectFrameStripPage(entry, attack), draw);
  assert.equal(frameStripFrameIndex(draw.strip, attack), (direction + 1) % 4);
  assert.equal(selectFrameStripPage(entry, { ...idle, targetId: 99 }), draw);
  assert.equal(selectFrameStripPage(entry, idle, { recoilProgress: 1 }), draw);
}
for (const moving of [false, true]) {
  previewRenderer._frameStripMovementVisual = () => ({ moving });
  const attacker = { ...entity, state: 'attack', targetId: 99 };
  assert.deepEqual(frameStripShadowOverrides(previewRenderer, [attacker], preview).get(entity.id)?.volumes, [],
    'both gameplay preview pages suppress the default projected proxy');
}
console.log('Bow gameplay preview: both atlases, cardinal poses, and projected-shadow suppression passed.');
