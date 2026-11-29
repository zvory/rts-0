import {SETUP,WEAPON_KIND} from '../../protocol.js';
// Two heading candidates only; appearance awaits user review. Gameplay still owns setup and shot timing.
export function machineGunnerHumanFrame(strip,entity,context){
 const now=Number(context.now)||0,spec=strip.directional,moving=context.frameStripMoving===true,setup=entity.setupState??SETUP.PACKED;
 const facing=moving?entity.facing:entity.weaponFacing??entity.facing??0,count=spec.directionCount,d=((Math.round((facing-spec.firstFacing)/(Math.PI*2/count))%count)+count)%count;
 if(setup===SETUP.DEPLOYED)return spec.firingStart+d*8+(context.recoilProgress>0&&context.recoilWeaponKind===WEAPON_KIND.MACHINE_GUNNER_MG?Math.floor(now*16/1000)%8:0);
 if(setup===SETUP.SETTING_UP||setup===SETUP.TEARING_DOWN){const p=Number(context.setupVisual?.frameProgress??context.setupVisual?.prongFactor)||0;return p<.4?d*4:spec.firingStart+d*8;}
 if(moving)return spec.runStart+d*8+Math.floor(now*strip.fps/1000)%8;
 return d*4+Math.floor(now*spec.idleFps/1000)%4;
}
