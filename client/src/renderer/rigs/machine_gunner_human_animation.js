import {SETUP,WEAPON_KIND} from '../../protocol.js';
// Two heading candidates only; appearance awaits user review. Gameplay still owns setup and shot timing.
export function machineGunnerHumanFrame(strip,entity,context){
 const now=Number(context.now)||0,spec=strip.directional,moving=context.frameStripMoving===true,setup=entity.setupState??SETUP.PACKED;
 const facing=moving?entity.facing:entity.weaponFacing??entity.facing??0,count=spec.directionCount,d=((Math.round((facing-spec.firstFacing)/(Math.PI*2/count))%count)+count)%count;
 if(setup===SETUP.DEPLOYED)return spec.firingStart+d*8+(context.recoilProgress>0&&context.recoilWeaponKind===WEAPON_KIND.MACHINE_GUNNER_MG?Math.floor(now*16/1000)%8:0);
 if(setup===SETUP.SETTING_UP||setup===SETUP.TEARING_DOWN){const p=Number(context.setupVisual?.frameProgress??context.setupVisual?.prongFactor)||0;const t=Math.max(0,Math.min(1,p)),step=Math.min(spec.setupFrames+1,Math.floor(t*(spec.setupFrames+2)));return step===0?d*4:step>spec.setupFrames?spec.firingStart+d*8:spec.setupStart+d*spec.setupFrames+step-1;}
 if(moving)return spec.runStart+d*8+Math.floor(now*strip.fps/1000)%8;
 return d*4+Math.floor(now*spec.idleFps/1000)%4;
}
