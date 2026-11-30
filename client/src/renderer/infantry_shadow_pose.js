import {KIND,SETUP} from '../protocol.js';
export function experimentalInfantryShadowVolumes(entity,prone=false){
 if(entity.kind!==KIND.MACHINE_GUNNER)return null;
 if(Number(entity.occupiedTrenchId)>0)return [{center:[0,0,3.5],size:[12,10,7],yaw:0,pitch:0}];
 if(prone||entity.setupState===SETUP.DEPLOYED)return [{center:[-4,0,1.25],size:[40,10,2.5],yaw:0,pitch:0}];
 return null;
}
