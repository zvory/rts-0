import { unitLoopFrame, unitFiringPhase } from "./unit_animation_timing.js";
import {WEAPON_KIND} from '../../protocol.js';
import {infantryTrenchHeading} from '../../config.js';
const clamp=v=>Math.max(0,Math.min(1,Number(v)||0));
const LOADED_FRAMES_PER_HEADING = 15;
const UNLOADED_FRAMES_PER_HEADING = 9;
const UNLOADED_START = 4 * LOADED_FRAMES_PER_HEADING;

export function panzerfaustFrameHeading(strip, frame) {
  const direction = frame < UNLOADED_START ? Math.floor(frame / LOADED_FRAMES_PER_HEADING)
    : Math.floor((frame - UNLOADED_START) / UNLOADED_FRAMES_PER_HEADING);
  return strip.panzerfaustHeadingIndices?.[direction];
}

// Facing, page selection and animation share one snapshot-aware rule.
export function panzerfaustVisualFacing(entity,context={}){
 const moving=typeof context.frameStripMoving==='boolean'?context.frameStripMoving:entity.state==='move';
 const launching=Number.isFinite(entity.panzerfaustWindupProgress)||(Number(context.recoilProgress)>0&&context.recoilWeaponKind===WEAPON_KIND.PANZERFAUST_LOADED_SHOT);
 return (!moving||launching)&&Number.isFinite(entity.weaponFacing)?entity.weaponFacing:Number.isFinite(entity.facing)?entity.facing:0;
}
export function panzerfaustHeading16(entity,context={}){
 if(context.occupiedTrench)return infantryTrenchHeading(entity);
 return ((Math.round((panzerfaustVisualFacing(entity,context)-Math.PI/2)/(Math.PI/8))%16)+16)%16;
}
export function panzerfaustLocalDirection(strip,entity,context={}){
 const indices=strip?.panzerfaustHeadingIndices;
 if(!indices)return ((Math.round((panzerfaustVisualFacing(entity,context)-Math.PI/2)/(Math.PI/2))%4)+4)%4;
 const heading=panzerfaustHeading16(entity,context),exact=indices.indexOf(heading);
 if(exact>=0)return exact;
 let best=0,distance=Infinity;indices.forEach((h,i)=>{const delta=Math.min((h-heading+16)%16,(heading-h+16)%16);if(delta<distance){best=i;distance=delta;}});return best;
}
export function selectPanzerfaustPage(entry,entity,context={}){
 if(!entry?.directionalPages)return entry;
 const heading=panzerfaustHeading16(entity,context);
 const exact=entry.directionalPages.find(page=>page.strip.panzerfaustHeadingIndices?.includes(heading));
 if(exact)return exact;
 // Partial review families snap intermediate headings to the closest authored view.
 let best=null,distance=Infinity;
 for(const page of entry.directionalPages)for(const h of page.strip.panzerfaustHeadingIndices||[]){const delta=Math.min((h-heading+16)%16,(heading-h+16)%16);if(delta<distance){best=page;distance=delta;}}
 return best;
}
// Simulation owns ammunition, windup and release; pages share the same pose layout.
export function panzerfaustCardinalFrame(instance,entity,context={}){
 const now=Number(context.now)||0,moving=typeof context.frameStripMoving==='boolean'?context.frameStripMoving:entity.state==='move';
 const firing=Number(context.recoilProgress)>0,launcherShot=firing&&context.recoilWeaponKind===WEAPON_KIND.PANZERFAUST_LOADED_SHOT;
 const winding=Number.isFinite(entity.panzerfaustWindupProgress),loaded=entity.panzerfaustLoaded===true||winding||launcherShot;
 const direction=panzerfaustLocalDirection(instance.strip,entity,context);
 instance.poseDirection=direction;
 const base=loaded?direction*LOADED_FRAMES_PER_HEADING:UNLOADED_START+direction*UNLOADED_FRAMES_PER_HEADING;let pose=0;
 if(winding)pose=9+Math.min(3,Math.floor(clamp(entity.panzerfaustWindupProgress)*4));
 else if(launcherShot)pose=unitFiringPhase(entity, context.recoilPhase)<.35?13:14;
 else if(moving&&!context.occupiedTrench)pose=1+unitLoopFrame(entity, now, 180, 4);
 else if(firing&&context.recoilWeaponKind===WEAPON_KIND.RIFLEMAN_RIFLE)pose=unitFiringPhase(entity, context.recoilPhase)<.3?7:unitFiringPhase(entity, context.recoilPhase)<.85?8:6;
 else if(context.occupiedTrench)pose=6;
 else if(entity.targetId!=null){
  if(instance.cardinalRifleTarget!==entity.targetId){instance.cardinalRifleTarget=entity.targetId;instance.cardinalRifleReadyAt=now;}
  pose=now-(instance.cardinalRifleReadyAt??now)<120?5:6;
 }
 if(moving||entity.targetId==null)instance.cardinalRifleTarget=null;
 return base+pose;
}
