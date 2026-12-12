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
assert.equal(createLiveFrameStrips().get('bow_novice').directionalStrips, STRIPS, 'approved family is the default production route');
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
console.log('Approved Bow full16: historical Lab profile, all headings, four run poses, draw/release feedback, model shadows and bounded atlases passed.');

const {frameStripSpriteOffset}=await import('../../client/src/renderer/rigs/frame_strip_runtime.js');
const {infantryGroundAnchor}=await import('../../client/src/renderer/rigs/infantry_ground_alignment.js');
const {bowLaunchOrigin}=await import('../../client/src/renderer/rigs/bow_launch_origin.js');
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
  const origin=bowLaunchOrigin(renderer,instance);
  assert(origin&&Number.isFinite(origin.x)&&Number.isFinite(origin.y));
  const rest=strip.poseGeometry.bowRestByFrame[frame];
  const expected={x:instance.container.x+((rest[0]-128)*strip.worldScale+offset.x)*scale,y:instance.container.y+((rest[1]-224)*strip.worldScale+offset.y)*scale};
  const foot=projectRendererWorldPoint(renderer,instance.container);
  const projected=projectRendererWorldPoint(renderer,origin);
  assert(Math.abs(projected.x-foot.x-(expected.x-instance.container.x)/foot.depth)<1e-8);
  assert(Math.abs(projected.y-foot.y-(expected.y-instance.container.y)/foot.depth)<1e-8,
   'arrow rest projects to the same screen offset as the moving upright sprite');
  instance.container.visible=false;
  assert.equal(bowLaunchOrigin(renderer,instance),null,'hidden pooled rigs cannot supply an origin');
  assert.deepEqual(sampleDiscipleFlight(flash,100,origin)?.x,origin.x,'release starts at bow rest');
  const endAt=100+100/.65;
  assert(Math.abs(sampleDiscipleFlight(flash,endAt,origin).x-500)<1e-8,'visual offset preserves original flight arrival time');
 }
}
console.log('Approved Bow: semantic soles and source bow rests across 16 headings, 160 poses, scale/tilt and original flight timing passed.');

// Exercise the production route with no visual profile, including every texture page and shadow.
const {liveFrameStripEntryFor,liveFrameStripTextureKey,selectLiveFrameStrip}=await import('../../client/src/renderer/rigs/frame_strip_routing.js');
const {liveUnitIconMarkupFor}=await import('../../client/src/renderer/rigs/unit_icon_sources.js');
const textures=new Map(STRIPS.map((strip,index)=>[liveFrameStripTextureKey('bow_novice',strip,index),{page:index}]));
const production={_liveFrameStripsByKind:createLiveFrameStrips(),_liveFrameStripTextures:textures,
 _rigRenderContextFor:()=>({now:0}),_frameStripMovementVisual:()=>({moving:false}),
 _liveRigPools:{liveUnitRigs:new Map()}};
assert.equal(liveFrameStripEntryFor(production,'bow_novice').directionalPages.length,4);
for(let d=0;d<16;d++){
 const facing=-Math.PI/2+d*Math.PI/8,entity={id:71,kind:'bow_novice',x:400,y:300,facing,weaponFacing:facing,state:'idle'};
 const page=selectLiveFrameStrip(production,entity,{});
 assert.equal(page.strip,STRIPS[Math.floor(d/4)]);
 assert.equal(page.texture.page,Math.floor(d/4));
 const shadow=frameStripShadowOverrides(production,[entity],new Map()).get(entity.id);
 assert(shadow.volumes.length>=20,'normal route supplies posed model shadows without overrides');
 assert.equal(shadow.facing,0);
 assert(shadow.groundOffsetY>0);
}
for(const teamColor of ['#ffffff','#0072b2','#d55e00']){
 const icon=liveUnitIconMarkupFor('bow_novice',{teamColor});
 assert(icon.includes('page-0-fixed.png')&&icon.includes('page-0-paint.png'));
 assert(icon.includes('width="2048"')&&icon.includes('height="1280"'));
 assert(!icon.includes('wind-runtime-strip'));
}
const approval=JSON.parse(fs.readFileSync(new URL('../../client/assets/rigs/bow-disciple-full16-candidate-v1/approval.json',import.meta.url)));
assert.equal(approval.userQuote,'That looks good, merge it.');
const {createHash}=await import('node:crypto');
for(const [path,sha]of Object.entries(approval.runtimeSha256))
 assert.equal(createHash('sha256').update(fs.readFileSync(new URL('../../'+path,import.meta.url))).digest('hex'),sha,'approval pins '+path);
console.log('Approved Bow production: all sixteen default pages, no-profile shadows, team-painted HUD icons and immutable appearance hashes passed.');
// A live fallback must not replace the shadow family selected by experimental rendering.
const rifleman={id:72,kind:'rifleman',x:400,y:300,state:'idle',facing:0};
const experimentalShadowStrip={...STRIPS[0],shadowVolumesByFrame:Array.from({length:40},()=>[{center:[123,0,10],size:[2,2,2]}])};
const experimentalRenderer={...production,_experimentalRiflemanFrameStrip:()=>({strip:experimentalShadowStrip})};
assert.equal(frameStripShadowOverrides(experimentalRenderer,[rifleman],new Map()).get(72).volumes[0].center[0],123,
 'experimental body/shadow family precedes the default live fallback');
for(const enabled of [false,true]){
 production._experimentalGraphicsEnabled=enabled;
 assert.equal(selectLiveFrameStrip(production,{kind:'bow_novice',facing:Math.PI,state:'idle'},{}).strip,STRIPS[3],
  'approved Bow default is independent of the graphics preference');
}

const page3key=liveFrameStripTextureKey('bow_novice',STRIPS[3],3);
textures.delete(page3key);
assert.equal(selectLiveFrameStrip(production,{kind:'bow_novice',facing:Math.PI,state:'idle'},{}).texture,undefined,
 'missing selected page remains missing rather than borrowing page zero');
const {installFakePixi}=await import('./pixi_fakes.mjs');
const {Renderer}=await import('../../client/src/renderer/index.js');
const restorePixi=installFakePixi();
try {
 const parent={clientWidth:640,clientHeight:480,appendChild(view){view.parentNode=this;},removeChild(view){view.parentNode=null;}};
 const renderer=await Renderer.create(parent);
 renderer._map={tileSize:32};
 for(const [index,strip]of STRIPS.entries())renderer._liveFrameStripTextures.set(liveFrameStripTextureKey('bow_novice',strip,index),PIXI.Texture.from('bow-page-'+index));
 const entity={id:7301,kind:'bow_novice',owner:1,x:400,y:300,hp:48,maxHp:48,state:'idle',facing:Math.PI,weaponFacing:Math.PI};
 const state={playerId:1,selection:new Set(),resources:{}};
 for(const enabled of [false,true]){
  renderer._experimentalGraphicsEnabled=enabled;
  renderer._drawUnit(entity,new Map([[1,'#0072b2']]),state);
  assert.equal(renderer._liveRigPools.liveUnitRigs.get(entity.id).strip,STRIPS[3],
   'normal body rendering selects page three in both graphics settings with no Lab override');
 }
 renderer._liveFrameStripTextures.delete(liveFrameStripTextureKey('bow_novice',STRIPS[3],3));
 assert.throws(()=>renderer._drawUnit(entity,new Map(),state),/missing live PNG frame-strip texture/,
  'a missing selected page fails rather than drawing page zero with incompatible metadata');
 renderer.destroy();
} finally {restorePixi();}
const {createMinimapAnimation}=await import('../../client/src/renderer/rigs/minimap_animation.js');
const minimap=createMinimapAnimation();
assert.equal(minimap.parts('bow_novice').length,160);
for(let d=0;d<16;d++){
 const facing=-Math.PI/2+d*Math.PI/8,e={id:8100+d,kind:'bow_novice',owner:1,x:400,y:300,state:'idle',facing,weaponFacing:facing};
 minimap.beginFrame([e],{},0);
 const part=minimap.layers(e)[0].part;
 assert.equal(part,`page:${Math.floor(d/4)}:frame:${(d%4)*10}`);
 const icon=liveUnitIconMarkupFor(e.kind,{minimapPart:part});
 assert(icon.includes(`page-${Math.floor(d/4)}-fixed.png`)&&icon.includes(`page-${Math.floor(d/4)}-paint.png`));
}
const drawing={id:9000,kind:'bow_novice',owner:1,x:400,y:300,state:'idle',targetId:99,facing:-Math.PI/2};
minimap.beginFrame([drawing],{},1000);assert.equal(minimap.layers(drawing)[0].part,'page:0:frame:5');
minimap.beginFrame([drawing],{},1480);assert.equal(minimap.layers(drawing)[0].part,'page:0:frame:7','minimap retains the target-acquisition draw clock');
minimap.destroy();

// The playable review scenario must exercise the same sun-projected model as a match.
// Sunless maps intentionally disable the GPU pass; this strip has no blob fallback.
const {supportsUnifiedGpuShadowPass}=await import('../../client/src/renderer/unified_gpu_shadows.js');
const review=JSON.parse(fs.readFileSync(new URL('../../server/assets/lab-scenarios/bow-full16-candidate.json',import.meta.url)));
const classic=JSON.parse(fs.readFileSync(new URL('../../server/assets/maps/classic.json',import.meta.url)));
assert.deepEqual(review.map.data.sun,classic.sun,'Bow review uses the normal Classic sunlight');
assert(supportsUnifiedGpuShadowPass(review.map.data),'review map enables actual model projection');
assert(!supportsUnifiedGpuShadowPass({...review.map.data,sun:undefined}),'sunless review reproduced the missing shadow');
const binding=JSON.parse(review.checkpointPayload).mapBinding;
assert.equal(binding.materializedMapHash,review.map.materializedHash);
assert.equal(binding.contentHash,review.map.contentHash);
for(const strip of STRIPS)for(const parts of strip.shadowVolumesByFrame){
 assert.equal(parts.length,22,'each pose has ten body/limb boxes and twelve separate yumi boxes');
 for(const part of parts){
  assert(part.center.every(Number.isFinite));
  assert(part.size.every(v=>Number.isFinite(v)&&v>0));
  assert(part.center[2]>=part.size[2]/2,'posed sole keeps proxy above the ground');
 }
}
console.log('Bow review: authored Classic sunlight enables the 160 posed model shadows; checkpoint bindings agree.');
const {execFileSync}=await import('node:child_process');
execFileSync(process.execPath,[new URL('../../client/assets/rigs/bow-disciple-full16-candidate-v1/authoring/create-scenario.mjs',import.meta.url).pathname,'--check'],{stdio:'pipe'});
console.log('Bow practice authoring reproduces the sunlit checkpoint and catalog without writes.');
