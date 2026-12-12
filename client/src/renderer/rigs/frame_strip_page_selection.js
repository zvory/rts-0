import { bowFull16Pose } from './bow_full16_animation.js';
import {SETUP,STATE} from '../../protocol.js';
import {selectPanzerfaustPage} from './panzerfaust_cardinal_animation.js';
import { frameStripDirectionIndex, frameStripEntityIsMoving, frameStripFiringFrameIndex, warAdeptThrustFrameIndex } from './frame_strip_runtime.js';

export function selectFrameStripPage(entry,entity,context={}){
 const pages=entry?.directionalPages;
 if (pages?.[0]?.strip.warAdeptCardinal) {
  const [stationary, strike, run, thrust] = pages;
  if (thrust && warAdeptThrustFrameIndex(thrust.strip, entity, context) != null) return thrust;
  if (Number(context.recoilProgress) > 0) {
   for (let index = 4; index < pages.length; index++) {
    const page = pages[index];
    if (page.strip.warAdeptThrust && warAdeptThrustFrameIndex(page.strip, entity, context) != null) return page;
   }
  }
  if (frameStripFiringFrameIndex(strike.strip, entity, context) != null) return strike;
  if (!frameStripEntityIsMoving(entity, context)) {
   if (entity.targetId != null || entity.state === STATE.ATTACK) {
    return pages.find(page => page.strip.warAdeptReady16) ?? stationary;
   }
   return stationary;
  }
  for (let index = 4; index < pages.length; index++) {
   const page = pages[index];
   const directional = page.strip.directional;
   if (!directional?.runCycles) continue;
   const heading = frameStripDirectionIndex(entity.facing, directional.firstFacing, directional.directionCount);
   if (directional.runCycles[heading]) return page;
  }
  return run;
 }
 if (pages?.some(page => page.strip.bowGameplayPage)) {
  const moving = context.frameStripMoving ?? (entity.state === STATE.MOVE);
  const aiming = !moving && (entity.targetId != null || entity.state === STATE.ATTACK || context.recoilProgress > 0);
  const pose = aiming ? 'draw' : 'locomotion';
  return pages.find(page => page.strip.bowGameplayPage === pose) || pages[0];
 }
 if(pages?.some(page=>page.strip.directional?.storedDirections)){
  const moving=typeof context.frameStripMoving==='boolean'?context.frameStripMoving:entity.state==='move',spec=pages[0].strip;
  if (spec.bowFull16) {
   const { heading } = bowFull16Pose(entity, context, spec.directional);
   return pages.find(page => page.strip.directional.storedDirections.includes(heading)) ?? null;
  }
  const firing=Number(context.recoilProgress)>0&&(!spec.firingWeaponKinds?.length||spec.firingWeaponKinds.includes(context.recoilWeaponKind));
  const facing=(!moving||firing)&&Number.isFinite(entity.weaponFacing)?entity.weaponFacing:Number.isFinite(entity.facing)?entity.facing:0;
  const count=spec.directional.directionCount,bearing=((facing-spec.directional.firstFacing)/(Math.PI*2)*count%count+count)%count;
  let best=null,distance=Infinity;
  for(const page of pages)for(const h of page.strip.directional.storedDirections){const delta=Math.abs(h-bearing),d=Math.min(delta,count-delta);if(d<distance){best=page;distance=d;}}
  return best;
 }
 if(!pages?.some(page=>page.strip.supportWeaponHeadingIndices))return selectPanzerfaustPage(entry,entity,context);
 // Support-weapon headings start at north and advance clockwise by 22.5°.
 const deploying=entity.setupState===SETUP.SETTING_UP||entity.setupState===SETUP.TEARING_DOWN;
 const moving=typeof context.frameStripMoving==='boolean'?context.frameStripMoving:entity.state==='move';
 const spec=pages[0].strip;
 const firing=Number(context.recoilProgress)>0&&(!spec.firingWeaponKinds?.length||spec.firingWeaponKinds.includes(context.recoilWeaponKind));
 const facing=deploying&&Number.isFinite(entity.setupFacing)?entity.setupFacing:
  (!moving||firing)&&Number.isFinite(entity.weaponFacing)?entity.weaponFacing:Number.isFinite(entity.facing)?entity.facing:0;
 const heading=((Math.round((facing+Math.PI/2)/(Math.PI/8))%16)+16)%16;
 let best=null,distance=Infinity;
 for(const page of pages)for(const h of page.strip.supportWeaponHeadingIndices||[]){
  const delta=Math.min((h-heading+16)%16,(heading-h+16)%16);
  if(delta<distance){best=page;distance=delta;}
 }
 return best;
}
