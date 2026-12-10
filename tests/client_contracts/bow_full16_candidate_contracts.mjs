import assert from 'node:assert/strict';
import fs from 'node:fs';
import {getVisualProfile} from '../../client/src/visual_profiles.js';
import {STRIPS} from '../../client/src/renderer/rigs/bow_full16_candidate_metadata.js';
import {createLiveFrameStrips} from '../../client/src/renderer/rigs/frame_strip_routing.js';
import {selectFrameStripPage} from '../../client/src/renderer/rigs/frame_strip_page_selection.js';
import {frameStripFrameIndex} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {frameStripShadowOverrides} from '../../client/src/renderer/frame_strip_shadow_overrides.js';
const override=getVisualProfile('bow-full16-candidate').frameStripOverrides[0];
assert.equal(override.directionalStrips,STRIPS);
assert(!STRIPS.includes(createLiveFrameStrips().get('bow_novice')),'candidate remains Lab-only');
const entry={directionalPages:STRIPS.map(strip=>({strip}))},reachable=new Set();
for(let d=0;d<16;d++){
 const facing=-Math.PI/2+d*Math.PI/8,entity={id:1,kind:'bow_novice',x:400,y:300,facing,weaponFacing:facing,state:'idle'},selected=selectFrameStripPage(entry,entity),strip=selected.strip,instance={strip};
 assert(strip.directional.storedDirections.includes(d));
 const frame=c=>frameStripFrameIndex(strip,entity,c,instance),base=(d%4)*10;
 assert.equal(frame({now:0}),base);reachable.add(d+':idle');
 const run=new Set();for(let now=0;now<1000;now+=40)run.add(frame({now,frameStripMoving:true}));assert.equal(run.size,4,'four real run phases reachable in '+d);
 for(const f of run){assert(f>=base+1&&f<=base+4);reachable.add(d+':'+f);}
 entity.targetId=99;entity.state='attack';for(const [now,phase]of [[1000,5],[1240,6],[1480,7]])assert.equal(frame({now,frameStripMoving:false}),base+phase);
 assert.equal(frame({now:1600,recoilProgress:1,recoilPhase:0}),base+8);assert.equal(frame({now:1700,recoilProgress:.2,recoilPhase:.9}),base+9);
 assert.equal(selectFrameStripPage(entry,{...entity,weaponFacing:facing+Math.PI},{frameStripMoving:true,recoilProgress:1}),selected,'moving body page ignores residual shot direction');
 assert(strip.shadowVolumesByFrame.every(x=>x.length>=20),'same posed model contributes body, limb and segmented bow shadow');
 const shadow=frameStripShadowOverrides({_rigRenderContextFor:()=>({now:1480}),_frameStripMovementVisual:()=>({moving:false}),_liveRigPools:{liveUnitRigs:new Map([[1,instance]])}},[entity],new Map([['bow_novice',entry]])).get(1);
 assert.equal(shadow.facing,0,'already rotated model volumes are not rotated twice');assert(shadow.volumes.length>=20);assert(shadow.groundOffsetY>0,'shadow shares rendered Bow ground anchor');
}
for(const strip of STRIPS){assert(strip.frameWidth*strip.frameColumns<=2048);assert(strip.frameHeight*Math.ceil(strip.frameCount/strip.frameColumns)<=2048);assert.equal(strip.frameCount,40);assert.equal(strip.frameDirections.length,40);}
const audit=JSON.parse(fs.readFileSync(new URL('../../client/assets/rigs/bow-disciple-full16-candidate-v1/generated/registration.json',import.meta.url)));
assert.equal(audit.frames.length,160);assert(audit.maxAlphaError<2/255);assert.equal(audit.frames.filter(x=>x.canonical).length,12);
for(const d of [8,9,12,13,14,15])assert(audit.frames.find(f=>f.phase==='release0'&&f.heading===['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'][d]).source.includes('heading-defect-cutout'),'mixed release selection retains original correct cells');
console.log('Bow full16 candidate: Lab isolation, all headings, four run poses, draw/release feedback, model shadows and bounded atlases passed.');

const {frameStripSpriteOffset}=await import('../../client/src/renderer/rigs/frame_strip_runtime.js');
const {infantryGroundAnchor}=await import('../../client/src/renderer/rigs/infantry_ground_alignment.js');
const {candidateBowLaunchOrigin}=await import('../../client/src/renderer/rigs/bow_candidate_launch_origin.js');
const {uprightBodyCorners,projectRendererWorldPoint}=await import('../../client/src/renderer/upright_unit_sprite.js');
const {tiltScreen}=await import('../../client/src/camera_tilt.js');
const {sampleDiscipleFlight}=await import('../../client/src/renderer/disciple_projectiles.js');
for(const strip of STRIPS)for(let frame=0;frame<40;frame++){
 const sole=strip.poseGeometry.soleByFrame[frame],offset=frameStripSpriteOffset(strip,frame);
 const bottom=(sole[1]-strip.anchorY*256)*strip.worldScale+offset.y;
 assert(Math.abs(bottom)<1e-9,'semantic sole, excluding bow/fringe, meets oval bottom in all 160 poses');
 for(const scale of [.8,1,1.3])for(const tilt of [0,35,45]){
  const e={id:1,kind:'bow_novice',x:400,y:300};
  const ground=infantryGroundAnchor(e,{},strip),view={viewW:1200,viewH:900,mapTilt:tilt};
  const actual=tiltScreen(view,uprightBodyCorners(view,ground,[{x:0,y:bottom*scale}])[0]);
  assert(Math.abs(actual.y-tiltScreen(view,ground).y)<1e-8,'scale and tilt preserve sole contact');
  const instance={
   strip, _frameIndex:frame,
   container:{x:ground.x+24,y:ground.y-12,visible:true,scale:{x:scale,y:scale}},
   sprite:{...offset,anchor:{x:strip.anchorX,y:strip.anchorY},scale:{x:strip.worldScale,y:strip.worldScale}},
  };
  const flash={daoOrigin:e,targetPos:{x:500,y:300},createdAt:0,weaponKind:'disciple_arrow'};
  const renderer={_mapTiltDegrees:tilt,world:{scale:{x:1},x:0,y:0},app:{renderer:{screen:{width:1200,height:900}}}};
  const origin=candidateBowLaunchOrigin(renderer,instance);
  assert(origin&&Number.isFinite(origin.x)&&Number.isFinite(origin.y));
  const rest=strip.poseGeometry.bowRestByFrame[frame];
  const expected={x:instance.container.x+((rest[0]-128)*strip.worldScale+offset.x)*scale,y:instance.container.y+((rest[1]-224)*strip.worldScale+offset.y)*scale};
  const foot=projectRendererWorldPoint(renderer,instance.container);
  const projected=projectRendererWorldPoint(renderer,origin);
  assert(Math.abs(projected.x-foot.x-(expected.x-instance.container.x)/foot.depth)<1e-8);
  assert(Math.abs(projected.y-foot.y-(expected.y-instance.container.y)/foot.depth)<1e-8,
   'arrow rest projects to the same screen offset as the moving upright sprite');
  instance.container.visible=false;
  assert.equal(candidateBowLaunchOrigin(renderer,instance),null,'hidden pooled rigs cannot supply an origin');
  assert.deepEqual(sampleDiscipleFlight(flash,100,origin)?.x,origin.x,'release starts at bow rest');
  const endAt=100+100/.65;
  assert(Math.abs(sampleDiscipleFlight(flash,endAt,origin).x-500)<1e-8,'visual offset preserves original flight arrival time');
 }
}
console.log('Bow candidate: semantic soles and source bow rests across 16 headings, 160 poses, scale/tilt and original flight timing passed.');
