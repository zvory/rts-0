import {STRIPS as SWORD_DISCIPLE_PAGES} from './rigs/sword_disciple_sixteen_metadata.js';
import {STRIPS as ROCKET_GAMEPLAY} from './rigs/rocket_truck_gameplay_metadata.js';
import {STRIPS as AT_APPROVED_PAGES} from './rigs/anti_tank_all_painted_metadata.js';
import {scaleAntiTankStrip} from './rigs/anti_tank_visual_scale.js';
import {COMMAND_SIXTEEN_STRIP} from './rigs/command_sixteen_metadata.js';
import {scaleDirectionalInfantryStrip} from './rigs/infantry_visual_scale.js';
import {STRIP as rifleman} from './rigs/rifleman_sixteen_metadata.js';
import {STRIP as machineGunner} from './rigs/machine_gunner_sixteen_metadata.js';
import {STRIP as machineGunnerTrench} from './rigs/infantry_machine_gunner_55_metadata.js';
import {PANZERFAUST_COMBINED_PAGES} from './rigs/panzerfaust_combined_review.js';
import {selectPanzerfaustPage} from './rigs/panzerfaust_cardinal_animation.js';
import {KIND} from '../protocol.js';
import {SCOUT_SIXTEEN_STRIP} from './rigs/scout_sixteen_metadata.js';
import {TANK_EIGHT_STRIP} from './rigs/tank_eight_metadata.js';
import {STRIPS as MORTAR_APPROVED_PAGES} from './rigs/mortar_sixteen_metadata.js';
import {selectFrameStripPage} from './rigs/frame_strip_page_selection.js';
const scaledAntiTankPages=Object.freeze(AT_APPROVED_PAGES.map(strip=>scaleAntiTankStrip(strip)));
const scaledRifleman=scaleDirectionalInfantryStrip(rifleman);
const scaledMachineGunner=scaleDirectionalInfantryStrip(machineGunner);
const scaledMachineGunnerTrench=scaleDirectionalInfantryStrip(machineGunnerTrench, true);

export function setExperimentalGraphicsEnabled(enabled, { deferUnitSprites = false } = {}){
 const changed=this._experimentalGraphicsEnabled!==(enabled===true);
 this._experimentalGraphicsEnabled=enabled===true;
 if(changed&&this._map){this.previewStaticTerrain(this._map);this._projectedUnitShadows?.setMap(this._map);}
 if(enabled && !deferUnitSprites){this._experimentalRiflemanFrameStrip();this._experimentalTankFrameStrip();}
}
export function _experimentalTankFrameStrip(entity=null){
 if(entity?.kind===KIND.ROCKET_LAUNCHER){const pages=this._rocketGameplayPages??ROCKET_GAMEPLAY.map((strip,i)=>({strip,texture:this._visualFrameStripTextureFor('rocket-gameplay-'+i,strip)}));if(pages.every(p=>p.texture))this._rocketGameplayPages=pages;const page=pages[Math.floor(Math.max(0,Math.min(18,entity.rocketRackCount??18))/7)];return page?.texture?page:null;}
 if(!this._experimentalGraphicsEnabled || entity && entity.kind!==KIND.TANK && entity.kind!==KIND.SCOUT_CAR && entity.kind!==KIND.COMMAND_CAR)return null;
 const strip=entity?.kind===KIND.COMMAND_CAR?COMMAND_SIXTEEN_STRIP:entity?.kind===KIND.SCOUT_CAR?SCOUT_SIXTEEN_STRIP:TANK_EIGHT_STRIP;
 // Feedback and health bars use pose geometry even when the body is a mesh.
 if(this._kjExperiment?.supports(entity?.kind ?? KIND.TANK, entity))return {strip};
 const texture=this._visualFrameStripTextureFor(entity?.kind===KIND.COMMAND_CAR?'command-sixteen':entity?.kind===KIND.SCOUT_CAR?'scout-sixteen':'tank-eight',strip);
 return texture?{strip,texture}:null;
}
export function _experimentalAntiTankFrameStrip(entity,renderContext=null){
 if(!this._experimentalGraphicsEnabled||entity?.kind!==KIND.ANTI_TANK_GUN)return null;
 const cache=this._experimentalInfantryStrips??=new Map();
 if(!cache.has('anti-tank-approved-sixteen')){
  const pages=scaledAntiTankPages.map(strip=>({strip,texture:this._visualFrameStripTextureFor('anti-tank-approved-sixteen',strip)}));
  if(pages.every(page=>page.texture))cache.set('anti-tank-approved-sixteen',{directionalPages:pages});
 }
 return selectFrameStripPage(cache.get('anti-tank-approved-sixteen'),entity,renderContext||{})||null;
}
export function _experimentalMortarFrameStrip(entity,renderContext=null){
 if(!this._experimentalGraphicsEnabled||entity?.kind!==KIND.MORTAR_TEAM)return null;
 const cache=this._experimentalInfantryStrips??=new Map();
 if(!cache.has('mortar-approved-sixteen')){
  const pages=MORTAR_APPROVED_PAGES.map(strip=>({strip,texture:this._visualFrameStripTextureFor('mortar-approved-sixteen',strip)}));
  if(pages.every(page=>page.texture))cache.set('mortar-approved-sixteen',{directionalPages:pages});
 }
 return selectFrameStripPage(cache.get('mortar-approved-sixteen'),entity,renderContext||{})||null;
}
// The historical method name remains the renderer seam for experimental infantry.
export function _experimentalRiflemanFrameStrip(entity=null,renderContext=null){
 if(!this._experimentalGraphicsEnabled)return null;
 let key='rifleman',strip=scaledRifleman;
 if(entity?.kind===KIND.MACHINE_GUNNER){
  const context=renderContext??this._unitRenderContexts?.get?.(entity.id);
  const trench=context?.occupiedTrench===true||Number(entity.occupiedTrenchId)>0;
  key=trench?'machine_gunner-trench':'machine_gunner';strip=trench?scaledMachineGunnerTrench:scaledMachineGunner;
 }
 else if(entity?.kind===KIND.WARRIOR){
  const context=renderContext??this._unitRenderContexts?.get?.(entity.id);
  // Occupied-trench art remains unchanged. Actual sword feedback selects the
  // approved four-pose strike inside this family; an attack order alone does not.
  if(context?.occupiedTrench===true||Number(entity.occupiedTrenchId)>0)return null;
  const cache=this._experimentalInfantryStrips??=new Map();
  if(!cache.has('sword-disciple-sixteen')){
   const pages=SWORD_DISCIPLE_PAGES.map(strip=>({strip,texture:this._visualFrameStripTextureFor('sword-disciple-sixteen',strip)}));
   if(pages.every(page=>page.texture))cache.set('sword-disciple-sixteen',{directionalPages:pages});
  }
  return selectFrameStripPage(cache.get('sword-disciple-sixteen'),entity,context||{})||null;
 }
 else if(entity?.kind===KIND.PANZERFAUST){
  const context=renderContext??this._unitRenderContexts?.get?.(entity.id);
  if(this._panzerfaust3dExperiment){
   const poses=this._panzerfaustModelPoses??={directionalPages:PANZERFAUST_COMBINED_PAGES.map(source=>({strip:scaleDirectionalInfantryStrip(source)}))};
   return selectPanzerfaustPage(poses,entity,context);
  }
  const cache=this._experimentalInfantryStrips??=new Map();
  if(!cache.has('panzerfaust-combined')){
   const pages=PANZERFAUST_COMBINED_PAGES.map(source=>{const strip=scaleDirectionalInfantryStrip(source);return {strip,texture:this._visualFrameStripTextureFor('panzerfaust-combined',strip)};});
   if(pages.every(page=>page.texture))cache.set('panzerfaust-combined',{directionalPages:pages});
  }
  return selectPanzerfaustPage(cache.get('panzerfaust-combined'),entity,context||{})||null;
 }else if(entity&&entity.kind!==KIND.RIFLEMAN)return null;
 if(this._rifleman3dExperiment)return {strip};
 const cache=this._experimentalInfantryStrips??=new Map();
 if(!cache.has(key)){const texture=this._visualFrameStripTextureFor(key,strip);if(texture)cache.set(key,{strip,texture});}
 return cache.get(key)??null;
}
