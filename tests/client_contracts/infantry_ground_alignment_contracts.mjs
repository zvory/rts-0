import assert from 'node:assert/strict';
import {STRIP as rifleman} from '../../client/src/renderer/rigs/rifleman_sixteen_metadata.js';
import {STRIP as trenchMg} from '../../client/src/renderer/rigs/infantry_machine_gunner_55_metadata.js';
import {INFANTRY_TRENCH, infantrySpriteTuning} from '../../client/src/config.js';
import {STRIP as mg} from '../../client/src/renderer/rigs/machine_gunner_sixteen_metadata.js';
import {PANZERFAUST_COMBINED_PAGES} from '../../client/src/renderer/rigs/panzerfaust_combined_review.js';
import {scaleDirectionalInfantryStrip} from '../../client/src/renderer/rigs/infantry_visual_scale.js';
import {frameStripFrameIndex,frameStripSpriteOffset,frameStripWorldScale} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {infantryGroundAnchor} from '../../client/src/renderer/rigs/infantry_ground_alignment.js';
import {createRigRenderContext, rigContainerScale} from '../../client/src/renderer/rigs/animation.js';
import {infantryMuzzle} from '../../client/src/renderer/rigs/infantry_pose_animation.js';
import {uprightBodyCorners} from '../../client/src/renderer/upright_unit_sprite.js';
import {selectionProxyForEntity} from '../../client/src/input/selection_projection.js';
import {frameStripRuntimeColorAdjustment} from '../../client/src/renderer/rigs/frame_strip_color_profile.js';
import {_ringRadius} from '../../client/src/renderer/entities.js';
import {tiltScreen} from '../../client/src/camera_tilt.js';

for (const [kind, scale] of [
  ["binoculars", 1.2], ["rifleman", 1.2], ["machine_gunner", 1.2],
  ["panzerfaust", 1.2], ["mortar_team", 1.2], ["tank", 1],
]) {
  assert.equal(rigContainerScale(createRigRenderContext({ kind })), scale);
}

const families=[['rifleman',rifleman],['machine_gunner',mg],...PANZERFAUST_COMBINED_PAGES.map(s=>['panzerfaust',s])];
for(const [kind,source] of families){
 const strip=scaleDirectionalInfantryStrip(source);
 const tuning=infantrySpriteTuning(kind);
 assert.equal(strip.worldScale,source.worldScale*(.7*1.1*tuning.size),'sprite scale follows the role calibration');
 const entity={id:1,kind,x:400,y:300,state:'idle',panzerfaustLoaded:true,setupState:'packed'};
 const ring=_ringRadius.call({_infantryFrameStrip:()=>({strip})},entity);
 const anchor=infantryGroundAnchor(entity);
 const previousRadius=kind==='machine_gunner'?10:9;
 assert(Math.abs(ring.rx-(previousRadius+6)*1.1*1.2)<1e-9,'selection oval follows the enlarged body and padding');
 const proxy=selectionProxyForEntity(entity, 32);
 assert(Math.abs(proxy.footprint.radiusPx-previousRadius*1.1*1.2)<1e-9,'marquee footprint follows enlarged physical radius');
 const bounds=points=>({width:Math.max(...points.map(p=>p.x))-Math.min(...points.map(p=>p.x)),height:Math.max(...points.map(p=>p.y))-Math.min(...points.map(p=>p.y))});
 const close=(actual,expected)=>assert(Math.abs(actual-expected)<1e-9);
 const trenchTuning=infantrySpriteTuning(kind,true);
 const trenchClickHeight=((46-15)*1.1*trenchTuning.size+4*1.1-trenchTuning.sink)*.85;
 for(const [extras,width,height] of [[{},28,52*1.1*tuning.size],[{occupiedTrenchId:1},28*.85,trenchClickHeight],...(kind==='machine_gunner'?[[{setupState:'deployed',facing:0,weaponFacing:0},58,22*1.1*tuning.size]]:[])]){
  const click=selectionProxyForEntity({...entity,...extras}, 32);
  const box=bounds(click.clickFootprint.points);
  close(box.width,width*1.1*1.2*(extras.occupiedTrenchId?trenchTuning.size:tuning.size));close(box.height,height*1.2);
 }
 assert.equal(frameStripRuntimeColorAdjustment(strip).brightness,kind==='machine_gunner'?85:kind==='panzerfaust'?115:100,'approved role brightness reaches the texture pipeline');
 assert.equal(anchor.y,entity.y+ring.cy+ring.ry,'body ground anchor is the lower edge of the selection oval');
 for(const heading of strip.panzerfaustHeadingIndices??Array.from({length:16},(_,i)=>i)){
  entity.facing=entity.weaponFacing=Math.PI/2+heading*Math.PI/8;
  const held=new Set([0,100,650,1300,3000,10000].map(now=>frameStripFrameIndex(strip,entity,{now,frameStripMoving:false},{})));
  assert.equal(held.size,1,'stationary infantry never cycles idle artwork');
  const motion=new Set([0,91,181,271,361,541,721].map(now=>frameStripFrameIndex(strip,{...entity,state:'move'},{now,frameStripMoving:true},{})));
  assert(motion.size>1,'walking/running animation remains enabled');
 }
 // Compare the actual projected quad's visible lower edge with the ring point,
 // across every authored action frame, camera tilt, depth and transient scale.
 for(let frame=0;frame<strip.frameCount;frame++){
  const b=strip.poseGeometry.frameBounds[frame],offset=frameStripSpriteOffset(strip,frame);
  if (strip.mgHumanAnimation && (frame >= strip.directional.firingStart && frame < strip.directional.setupStart
      || frame >= strip.directional.setupStart && (frame-strip.directional.setupStart)%strip.directional.setupFrames >= 2)) {
    assert.equal(offset.y,(strip.anchorY*strip.frameHeight-strip.frameOrigins[frame][1])*strip.worldScale,'prone and last two deploy drawings retain their original placement');
    continue;
  }
  const bottom=(b.y+b.height-strip.anchorY*strip.frameHeight)*strip.worldScale+offset.y;
  assert(Math.abs(bottom)<1e-9,'visible lower edge has no residual padding/pose offset');
  for(const mapTilt of [0,35,45])for(const y of [100,500,900])for(const scale of [.8,1,1.25]){
   const view={viewW:1200,viewH:950,mapTilt},ground={x:400,y:y+ring.cy+ring.ry};
   const corners=uprightBodyCorners(view,ground,[{x:0,y:bottom*scale}]);
   const actual=tiltScreen(view,corners[0]),expected=tiltScreen(view,ground);
   assert(Math.abs(actual.y-expected.y)<1e-8,'projected sprite bottom meets projected oval bottom at all depths');
  }
  const muzzle=infantryMuzzle(strip,entity,frame);
  const sourcePoint=strip.poseGeometry.muzzleByFrame[frame],pivot=strip.frameOrigins[frame];
  const pixelY=pivot[1]+sourcePoint.y/strip.worldScale;
  const renderedY=anchor.y+(pixelY-strip.anchorY*strip.frameHeight)*strip.worldScale+offset.y;
  assert(Math.abs(muzzle.y-renderedY)<1e-8,'muzzle follows the same visible pixel translation');
 }
 const trench={occupiedTrench:true},frame=frameStripFrameIndex(strip,entity,trench,{});
 assert.equal(infantryGroundAnchor(entity,trench).y,entity.y,'trench anchor retains authored sink/clip policy');
 if (kind !== 'rifleman') {
  assert.equal(frameStripSpriteOffset(strip,frame,trench).y,(strip.anchorY*strip.frameHeight-strip.frameOrigins[frame][1])*strip.worldScale);
 }
 assert.equal(source.frameCount,strip.frameCount,'authored idle frames remain in the assets');
}
console.log('Infantry: static idle playback, preserved motion and per-role scale, all-frame oval-bottom projection and muzzle alignment passed.');

// East-facing helmet landmarks in the aiming frames, excluding raised equipment.
const aimingStrips = [rifleman, trenchMg, PANZERFAUST_COMBINED_PAGES[0]];
const eastHelmetTop = [34.5, 33, 52];
const occupied = { occupiedTrench: true };
const helmetOffsets = aimingStrips.map((source, index) => {
 const strip = scaleDirectionalInfantryStrip(source, true);
 const entity = {kind: source.unit, x: 0, y: 0, facing: 0, setupState: 'deployed', panzerfaustLoaded: true};
 const frame = frameStripFrameIndex(strip, entity, occupied, { strip });
 const pivotOffset = (strip.anchorY * strip.frameHeight - strip.frameOrigins[frame][1]) * strip.worldScale;
 const poseOffset = frameStripSpriteOffset(strip, frame, occupied).y - pivotOffset;
 const sink = INFANTRY_TRENCH.sinkPx * strip.infantryVisualScale;
 const muzzle = infantryMuzzle(strip, entity, frame, 1, true, INFANTRY_TRENCH.sinkPx, occupied);
 assert(Math.abs(muzzle.y - (strip.poseGeometry.muzzleByFrame[frame].y + poseOffset + sink)) < 1e-9);
 return -eastHelmetTop[index] * strip.infantryVisualScale + poseOffset + sink;
});
for (const [index, source] of aimingStrips.entries()) {
 const tuning = infantrySpriteTuning(source.unit, true);
 const expected = helmetOffsets[2] * tuning.size + tuning.sink;
 assert(Math.abs(helmetOffsets[index] - expected) < 0.5, 'occupied helmets follow size and sink at the same ground anchor');
}

for (const setupState of ['deployed','setting_up','tearing_down']) {
 const e={id:1,kind:'machine_gunner',x:400,y:300,setupState};
 for (const progress of [.2,.4,.6,.75,.95]) {
  const context={setupVisual:{frameProgress:progress}};
  assert.equal(infantryGroundAnchor(e,context).y===e.y,setupState==='deployed'||progress>=.5,'prone and late deployment use original ground anchor in both directions');
 }
}

const { _infantryFrameStrip: infantryRoute } = await import('../../client/src/renderer/directional_strips.js');
const infantryRenderer = { _visualFrameStripTextureFor: () => ({}) };
const deployedMg = { kind: 'machine_gunner', setupState: 'deployed', facing: 0 };
const { strip: proneStrip } = infantryRoute.call(infantryRenderer, deployedMg);
const { strip: occupiedStrip } = infantryRoute.call(infantryRenderer, { ...deployedMg, occupiedTrenchId: 1 });
assert.equal(proneStrip.worldScale, mg.worldScale * (.7 * 1.1), 'open ground retains the regular prone scale');
assert.equal(occupiedStrip.worldScale, trenchMg.worldScale * (.7 * 1.1 * infantrySpriteTuning('machine_gunner', true).size));
assert.equal(frameStripFrameIndex(proneStrip, deployedMg, {}), mg.directional.firingStart + 12 * mg.directional.firingFrames);
assert.equal(frameStripFrameIndex(occupiedStrip, deployedMg, occupied), 12 * 16 + 14, 'the enlarged trench strip uses the ready pose');

// NW uses a percentage-point scale adjustment and a translation in final upright pixels.
const northwestMg = { ...deployedMg, id: 1, x: 400, y: 300, facing: -3 * Math.PI / 4, occupiedTrenchId: 1 };
const northwestFrame = frameStripFrameIndex(occupiedStrip, northwestMg, occupied);
const northwestScale = frameStripWorldScale(occupiedStrip, northwestMg, occupied, northwestFrame);
assert(Math.abs(northwestScale - trenchMg.worldScale * (0.7 * 1.1 * 1.44)) < 1e-9);
assert.equal(frameStripWorldScale(occupiedStrip, northwestMg, occupied), northwestScale);
assert.equal(frameStripWorldScale(occupiedStrip, northwestMg, {}, northwestFrame), occupiedStrip.worldScale);
const northwestClick = selectionProxyForEntity(northwestMg, 32).clickFootprint;
const clickXs = northwestClick.points.map(point => point.x);
assert.equal((Math.min(...clickXs) + Math.max(...clickXs)) / 2, northwestMg.x + 2);

// Reconstruct the muzzle from sprite pixels using the same scale, offset and sink as the rig.
const [pivotX, pivotY] = occupiedStrip.frameOrigins[northwestFrame];
const sourceMuzzle = occupiedStrip.poseGeometry.muzzleByFrame[northwestFrame];
const offset = frameStripSpriteOffset(occupiedStrip, northwestFrame, occupied, northwestMg);
const scale = rigContainerScale(occupied);
const sink = INFANTRY_TRENCH.sinkPx * occupiedStrip.infantryVisualScale;
const muzzle = infantryMuzzle(occupiedStrip, northwestMg, northwestFrame, scale, true,
  INFANTRY_TRENCH.sinkPx, occupied);
const pixelX = pivotX + sourceMuzzle.x / occupiedStrip.worldScale;
const pixelY = pivotY + sourceMuzzle.y / occupiedStrip.worldScale;
assert(Math.abs(muzzle.x - northwestMg.x - ((pixelX - occupiedStrip.anchorX * occupiedStrip.frameWidth) * northwestScale + offset.x) * scale) < 1e-9);
assert(Math.abs(muzzle.y - northwestMg.y - ((pixelY - occupiedStrip.anchorY * occupiedStrip.frameHeight) * northwestScale + offset.y + sink) * scale) < 1e-9);

// Residual interpolation after entering a trench must use the occupied heading.
const recentMovement = { ...occupied, now: 100, frameStripMoving: true };
const packedMg = { ...northwestMg, facing: 0, weaponFacing: -3 * Math.PI / 4, setupState: 'packed' };
assert.equal(frameStripFrameIndex(occupiedStrip, packedMg, recentMovement), 6 * 16,
  'packed MGs face the weapon heading and hold still immediately on occupation');

const northeastFacing = -Math.PI / 4;
const panzerfaust = { ...northwestMg, kind: 'panzerfaust', facing: 0, weaponFacing: northeastFacing };
const { strip: panzerfaustStrip } = infantryRoute.call(infantryRenderer, panzerfaust, recentMovement);
assert.equal(panzerfaustStrip.panzerfaustHeadingIndices[0], 10, 'the launcher selects the NE atlas page while occupied');
for (const panzerfaustLoaded of [true, false]) {
  const occupant = { ...panzerfaust, panzerfaustLoaded };
  const frame = frameStripFrameIndex(panzerfaustStrip, occupant, recentMovement);
  const hitXs = selectionProxyForEntity(occupant, 32).clickFootprint.points.map(point => point.x);
  assert.equal(frame, panzerfaustLoaded ? 6 : 66);
  assert.equal((Math.min(...hitXs) + Math.max(...hitXs)) / 2, occupant.x - 4.5);
  const [pivotX] = panzerfaustStrip.frameOrigins[frame];
  const shift = frameStripSpriteOffset(panzerfaustStrip, frame, recentMovement).x;
  const pivotOffset = (panzerfaustStrip.anchorX * panzerfaustStrip.frameWidth - pivotX) * panzerfaustStrip.worldScale;
  assert(Math.abs((shift - pivotOffset) * scale + 4.5) < 1e-9,
    'loaded and unloaded poses share the click target’s NE translation');
}

// Sword Disciples use their unchanged legacy oval, including its offset centre.
const {WARRIOR_PNG_FRAME_STRIP:classicSword}=await import('../../client/src/renderer/rigs/warrior_png_strip.js');
const {infantryFrameAlignmentY,infantryGroundShadowAlignmentY,isDirectionalInfantryStrip}=await import('../../client/src/renderer/rigs/infantry_ground_alignment.js');
const swordsman={id:1,kind:'warrior',x:400,y:300,state:'idle'};
const {strip:sword}=infantryRoute.call({_visualFrameStripTextureFor:()=>({})},swordsman);
assert(sword.frameCount>=48,'grounding covers the active production attack family as well as idle/run');
const swordRing=_ringRadius.call({_infantryFrameStrip:()=>({strip:sword})},swordsman);
const swordGround=infantryGroundAnchor(swordsman);
assert(Math.abs(swordGround.y-swordsman.y-swordRing.cy-swordRing.ry)<1e-9,'Sword Disciple uses bottom of its unchanged selection oval');
assert(swordRing.cy>0,'existing Sword Disciple oval centre is preserved');
assert(isDirectionalInfantryStrip(sword));
assert(!isDirectionalInfantryStrip(classicSword),'classic warrior art retains original anchor');
for(let frame=0;frame<sword.frameCount;frame++){
 const b=sword.poseGeometry.frameBounds[frame],offset=frameStripSpriteOffset(sword,frame);
 const bottom=(b.y+b.height-sword.frameHeight*sword.anchorY)*sword.worldScale+offset.y;
 assert(Math.abs(bottom)<1e-9,'every sword frame visible bottom meets its body anchor');
 for(const mapTilt of [0,35,45])for(const y of [100,500,900]){
  const view={viewW:1200,viewH:950,mapTilt},ground={x:400,y:y+swordRing.cy+swordRing.ry};
  const actual=tiltScreen(view,uprightBodyCorners(view,ground,[{x:0,y:bottom}])[0]),expected=tiltScreen(view,ground);
  assert(Math.abs(actual.y-expected.y)<1e-8,'Sword Disciple projected bottom meets oval bottom across depth and tilt');
  const shadowY=infantryGroundShadowAlignmentY(sword,frame,{},mapTilt);
  assert(Math.abs(shadowY*Math.cos(mapTilt*Math.PI/180)-infantryFrameAlignmentY(sword,frame))<1e-9,'model contacts follow the same upright body translation');
 }
 assert.equal(infantryFrameAlignmentY(sword,frame,{occupiedTrench:true}),0,'trench registration remains unchanged');
}
const swordProxy=selectionProxyForEntity(swordsman, 32),trenchProxy=selectionProxyForEntity({...swordsman,occupiedTrenchId:1},32);
assert.equal(swordProxy.uprightAnchor.y,swordGround.y,'point-click body follows translated sword sprite');
assert.equal(swordProxy.footprint.radiusPx,trenchProxy.footprint.radiusPx,'collision/marquee footprint remains unchanged');
assert.equal(infantryGroundAnchor({...swordsman,occupiedTrenchId:1}).y,swordsman.y);
console.log('Sword Disciple: all-frame oval-bottom projection, contact translation, click anchor and unchanged classic/trench/marquee behavior passed.');

const { selectFrameStripPage } = await import('../../client/src/renderer/rigs/frame_strip_page_selection.js');
const { frameStripShadowOverrides } = await import('../../client/src/renderer/frame_strip_shadow_overrides.js');
const candidatePages = Array.from({ length: 4 }, (_, page) => ({
  strip: {
    unit: 'bow_novice',
    bowFull16: true,
    bowDiscipleGroundAlignment: true,
    uprightBillboard: true,
    fps: 5,
    worldScale: 0.5,
    frameOrigins: Array.from({ length: 40 }, () => [100, 50]),
    poseGeometry: { frameBounds: Array.from({ length: 40 }, () => ({ y: 20, height: 40 })) },
    shadowWorldSpace: true,
    shadowVolumesByFrame: Array.from({ length: 40 }, () => [{ center: [0, 0, 2], size: [1, 1, 4] }]),
    directional: {
      firstFacing: -Math.PI / 2,
      directionCount: 16,
      storedDirections: Array.from({ length: 4 }, (_, i) => page * 4 + i),
    },
  },
}));
const candidateEntry = { directionalPages: candidatePages };
const headingAngle = heading => -Math.PI / 2 + heading * Math.PI / 8;
const archer = { id: 1, kind: 'bow_novice', state: 'idle', x: 400, y: 300, weaponFacing: headingAngle(9) };
for (const boundary of [3.5, 7.5, 11.5, 15.5]) {
  for (const delta of [-0.001, 0, 0.001]) {
    const facing = headingAngle(boundary + delta);
    const heading = (Math.floor(boundary) + Number(delta >= 0)) % 16;
    const unit = { ...archer, facing };
    const page = selectFrameStripPage(candidateEntry, unit);
    const frame = frameStripFrameIndex(page.strip, unit, null);
    const actual = page.strip.directional.storedDirections[frame / 10];
    if (delta === 0) {
      assert([Math.floor(boundary), heading].includes(actual), 'halfway angles still use an adjacent heading');
    } else {
      assert.equal(actual, heading);
    }
  }
}
archer.facing = headingAngle(0);
const attack = { ...archer, state: 'attack', targetId: 2 };
assert.equal(selectFrameStripPage(candidateEntry, attack), candidatePages[2]);
assert.equal(frameStripFrameIndex(candidatePages[2].strip, attack, { now: 10 }), 15);
assert.equal(selectFrameStripPage(candidateEntry, attack, { frameStripMoving: true, recoilProgress: 1 }), candidatePages[0]);

const shadowContext = { visualScale: 1.25 };
const renderer = {
  _mapTiltDegrees: 35,
  _rigRenderContextFor: () => shadowContext,
  _frameStripMovementVisual: () => ({ moving: false }),
};
const shadow = frameStripShadowOverrides(renderer, [archer], new Map([['bow_novice', candidateEntry]])).get(1);
const bowStrip = candidatePages[0].strip;
const bowGround = infantryGroundAnchor(archer, shadowContext, bowStrip);
const projectedRegistration = (archer.y + shadow.groundOffsetY - bowGround.y) * Math.cos(35 * Math.PI / 180);
assert(Math.abs(projectedRegistration - infantryFrameAlignmentY(bowStrip, 0, shadowContext) * shadowContext.visualScale) < 1e-9);
console.log('Bow candidate: atlas boundaries, idle and attack facing, and scaled shadow registration passed.');
