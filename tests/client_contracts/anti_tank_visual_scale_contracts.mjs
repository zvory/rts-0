import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {STRIP as PAIR, MODEL_STRIP} from '../../client/src/renderer/rigs/anti_tank_layered_candidate_metadata.js';
import {STRIP as CARDINAL} from '../../client/src/renderer/rigs/anti_tank_cardinal_candidate_metadata.js';
import {STRIP as APPROVED_CARDINAL} from '../../client/src/renderer/rigs/anti_tank_approved_cardinals.js';
import {AT_GUN_VISUAL_SCALE, scaleAntiTankStrip} from '../../client/src/renderer/rigs/anti_tank_visual_scale.js';
import {frameStripWorldScale, frameStripSpriteOffset} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {experimentalInfantryMuzzle} from '../../client/src/renderer/rigs/infantry_pose_animation.js';
import {supportRecoilOffset} from '../../client/src/renderer/rigs/directional_support_recoil.js';
import {getVisualProfile} from '../../client/src/visual_profiles.js';
const factor=0.75;
const near=(a,b)=>assert(Math.abs(a-b)<1e-10,`${a} != ${b}`);
assert.equal(AT_GUN_VISUAL_SCALE,factor);
for(const source of [PAIR,MODEL_STRIP,CARDINAL]){
 const before=JSON.stringify(source),scaled=scaleAntiTankStrip(source);
 assert.equal(frameStripWorldScale(scaled,{}),frameStripWorldScale(source,{})*factor);
 for(const key of ['image','teamPaint','frameOrigins','frameDirections','directional'])assert.equal(scaled[key],source[key]);
 assert.equal(scaled.poseGeometry.frameBounds,source.poseGeometry.frameBounds,'HP texture bounds remain in texels');
 for(let frame=0;frame<source.frameCount;frame++){
  const entity={x:100,y:200},a=experimentalInfantryMuzzle(source,entity,frame),b=experimentalInfantryMuzzle(scaled,entity,frame);
  near(b.x-entity.x,(a.x-entity.x)*factor);
  assert(Math.abs((b.y-entity.y)-(a.y-entity.y)*factor)<1e-12);
  const context={recoilProgress:1,recoilWeaponKind:'anti_tank_gun'};
  const kick=supportRecoilOffset(source,frame,context),smallKick=supportRecoilOffset(scaled,frame,context);
  near(smallKick.x,kick.x*factor);near(smallKick.y,kick.y*factor);
  const offset=frameStripSpriteOffset(source,frame,context),smallOffset=frameStripSpriteOffset(scaled,frame,context);
  near(smallOffset.x,offset.x*factor);near(smallOffset.y,offset.y*factor);
  source.shadowVolumesByFrame[frame].forEach((part,i)=>{
   const actual=scaled.shadowVolumesByFrame[frame][i];
   assert.deepEqual(actual.center,part.center.map(v=>v*factor));
   assert.deepEqual(actual.size,part.size.map(v=>v*factor));
   assert.equal(actual.yaw,part.yaw);assert.equal(actual.pitch,part.pitch);
  });
  const top=source.poseGeometry.frameBounds[frame].y-source.anchorY*source.frameHeight;
  assert.equal(top*scaled.worldScale,(top*source.worldScale)*factor,'HP top follows the smaller body');
 }
 for(const key of ['groundContactPoints','groundContactPointsByFrame']){
  const a=source[key]?.flat(),b=scaled[key]?.flat();
  a?.forEach((point,i)=>{for(const coordinate of ['x','y','rx','ry'])assert.equal(b[i][coordinate],point[coordinate]*factor);});
 }
 assert.equal(JSON.stringify(source),before,'shared source metadata remains immutable');
}
assert.equal(APPROVED_CARDINAL.worldScale,CARDINAL.worldScale*factor);
for(const id of ['anti-tank-pair','anti-tank-cardinals','anti-tank-model-camera'])assert.equal(getVisualProfile(id).frameStripOverrides[0].strip.worldScale,0.375);
console.log('AT visual scale: body, HP top, muzzle, recoil, shadow volumes and contact pads shrink uniformly by 25 percent');

const approval=JSON.parse(readFileSync(new URL('../../client/assets/rigs/anti-tank-cardinal-candidate-v1/approval.json',import.meta.url)));
assert.equal(approval.runtimeScale,factor);
for(const [path,hash]of Object.entries(approval.sha256))assert.equal(createHash('sha256').update(readFileSync(new URL('../../'+path,import.meta.url))).digest('hex'),hash,`approved source changed: ${path}`);
