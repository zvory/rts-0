import { unitLoopFrame, unitFiringPhase } from "./unit_animation_timing.js";
import {SETUP,WEAPON_KIND} from '../../protocol.js';
import {infantryTrenchHeading,infantryTrenchScaleRatio} from '../../config.js';
import {riflemanPoseFrame} from './rifleman_pose_animation.js';
import {infantryFrameAlignmentY,infantryGroundAnchor,infantryTrenchFrameTuning} from './infantry_ground_alignment.js';
const clamp=v=>Math.max(0,Math.min(1,Number(v)||0));
export function infantryPoseFrame(instance,entity,context){
 const strip=instance.strip;
 if(strip.infantryAnimation==='rifleman')return riflemanPoseFrame(instance,entity,context);
 const trench=Boolean(context.occupiedTrench);
 const moving=!trench&&(typeof context.frameStripMoving==="boolean"?context.frameStripMoving:entity.state==="move"),now=Number(context.now)||0;
 // Movement can linger briefly after stopping; launcher handling already owns the pose.
 const launching=Number.isFinite(entity.panzerfaustWindupProgress)
  || Number(context.recoilProgress)>0&&context.recoilWeaponKind===WEAPON_KIND.PANZERFAUST_LOADED_SHOT;
 const facing=(!moving||launching)&&Number.isFinite(entity.weaponFacing)?entity.weaponFacing:Number.isFinite(entity.facing)?entity.facing:0;
 const direction=trench?infantryTrenchHeading(entity):((Math.round((facing-Math.PI/2)/(Math.PI/8))%16)+16)%16;instance.poseDirection=direction;
 const firing=Number(context.recoilProgress)>0,mg=strip.infantryAnimation==='machine_gunner';let pose=0;
 if(mg){
  const setup=entity.setupState??SETUP.PACKED;
  if(moving&&setup===SETUP.PACKED)pose=1+unitLoopFrame(entity, now, 90, 6);
  else if(setup===SETUP.DEPLOYED)pose=trench?(firing&&context.recoilWeaponKind===WEAPON_KIND.MACHINE_GUNNER_MG?15:14):(firing&&context.recoilWeaponKind===WEAPON_KIND.MACHINE_GUNNER_MG?11:10);
  else if(setup===SETUP.SETTING_UP||setup===SETUP.TEARING_DOWN){const p=clamp(context.setupVisual?.frameProgress??context.setupVisual?.prongFactor);pose=trench?[12,13,14,14][Math.min(3,Math.floor(p*4))]:[0,7,8,9,10][Math.min(4,Math.floor(p*5))];}
 }else{
  const windup=entity.panzerfaustWindupProgress;
  if(Number.isFinite(windup))pose=8+Math.min(3,Math.floor(clamp(windup)*4));
  else if(firing&&context.recoilWeaponKind===WEAPON_KIND.PANZERFAUST_LOADED_SHOT)pose=unitFiringPhase(entity, context.recoilPhase)<.2?12:unitFiringPhase(entity, context.recoilPhase)<.65?13:14;
  else if(moving&&!context.occupiedTrench)pose=2+unitLoopFrame(entity, now, 90, 6);
  else if(firing&&context.recoilWeaponKind===WEAPON_KIND.RIFLEMAN_RIFLE)pose=unitFiringPhase(entity, context.recoilPhase)*420>=350?15:1;
  else if(trench||entity.targetId!=null)pose=1;
 }
 return direction*16+pose;
}
export function experimentalInfantryMuzzle(strip,entity,frame,scale=1,occupiedTrench=false,sinkPx=0,context={occupiedTrench}){
 const point=strip.poseGeometry.muzzleByFrame[frame]??{x:0,y:0};
 const ground=infantryGroundAnchor(entity,context);
 const translation = infantryTrenchFrameTuning(strip, frame, context);
 const poseScale = infantryTrenchScaleRatio(strip.unit, translation);
 const sink = occupiedTrench ? sinkPx * (strip.infantryVisualScale ?? 1) : 0;
 return {
  x: ground.x + point.x * poseScale * scale + (translation?.x ?? 0),
  y: ground.y + (point.y * poseScale + infantryFrameAlignmentY(strip, frame, context) + sink) * scale + (translation?.y ?? 0),
 };
}
