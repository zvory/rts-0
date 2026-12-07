import { unitLoopFrame } from './unit_animation_timing.js';
import { STATE } from '../../protocol.js';

// Lab presentation only. Target acquisition starts the draw; real shot feedback
// selects release. This clock never delays authoritative arrows or damage.
export function bowFull16CandidateFrame(instance, entity, context = {}, strip = instance.strip) {
 const now=Number(context.now)||0;
 const moving=typeof context.frameStripMoving==='boolean'?context.frameStripMoving:entity.state===STATE.MOVE;
 const facing=!moving&&Number.isFinite(entity.weaponFacing)?entity.weaponFacing:Number(entity.facing)||0;
 const heading=((Math.round((facing+Math.PI/2)/(Math.PI/8))%16)+16)%16;
 const direction=Math.max(0,strip.directional.storedDirections.indexOf(heading));
 const aiming=!moving&&(entity.targetId!=null||entity.state===STATE.ATTACK);
 const firing=!moving&&Number(context.recoilProgress)>0;
 let phase=0;
 if(moving){phase=1+unitLoopFrame(entity,now,1000/strip.fps,4);instance.bowDrawStartedAt=null;}
 else if(firing){phase=Number(context.recoilPhase)<.45?8:9;instance.bowDrawStartedAt=now;}
 else if(aiming){
  if(instance.bowTarget!==entity.targetId||!Number.isFinite(instance.bowDrawStartedAt))instance.bowDrawStartedAt=now;
  phase=5+Math.min(2,Math.floor(Math.max(0,now-instance.bowDrawStartedAt)/240));
 }else instance.bowDrawStartedAt=null;
 instance.bowTarget=entity.targetId;
 return direction*10+phase;
}
