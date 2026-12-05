import { unitLoopFrame } from "./unit_animation_timing.js";
import {SETUP,WEAPON_KIND} from '../../protocol.js';
// Gameplay owns deployment and shot timing; strip metadata owns drawing counts.
export function machineGunnerHumanFrame(strip,entity,context){
 const now=Number(context.now)||0,spec=strip.directional,moving=context.frameStripMoving===true,setup=entity.setupState??SETUP.PACKED;
 const facing=moving?entity.facing:entity.weaponFacing??entity.facing??0,count=spec.directionCount,d=((Math.round((facing-spec.firstFacing)/(Math.PI*2/count))%count)+count)%count;
 const idle=spec.idleFrames??4,run=spec.runFrames??8,fire=spec.firingFrames??8,idleStart=spec.idleStart??0;
 if(setup===SETUP.DEPLOYED)return spec.firingStart+d*fire+(context.recoilProgress>0&&context.recoilWeaponKind===WEAPON_KIND.MACHINE_GUNNER_MG?unitLoopFrame(entity, now, 1000 / 16, fire):0);
 if(setup===SETUP.SETTING_UP||setup===SETUP.TEARING_DOWN){const p=Number(context.setupVisual?.frameProgress??context.setupVisual?.prongFactor)||0;const t=Math.max(0,Math.min(1,p)),step=Math.min(spec.setupFrames+1,Math.floor(t*(spec.setupFrames+2)));return step===0?idleStart+d*idle:step>spec.setupFrames?spec.firingStart+d*fire:spec.setupStart+d*spec.setupFrames+step-1;}
 if(moving)return spec.runStart+d*run+unitLoopFrame(entity, now, 1000 / strip.fps, run);
 return idleStart+d*idle;
}
