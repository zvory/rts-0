import {STRIPS as SWORD_DISCIPLE_PAGES} from './rigs/sword_disciple_sixteen_metadata.js';
import {STRIPS as ROCKET_GAMEPLAY} from './rigs/rocket_truck_gameplay_metadata.js';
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
import {selectFrameStripPage} from './rigs/frame_strip_page_selection.js';
const scaledRifleman=scaleDirectionalInfantryStrip(rifleman);
const scaledMachineGunner=scaleDirectionalInfantryStrip(machineGunner);
const scaledMachineGunnerTrench=scaleDirectionalInfantryStrip(machineGunnerTrench, true);

// The HUD and muzzle effects still use pose geometry. No pose lookup may
// request a body texture, even for a unit selected before its first draw.
export function _vehicleFrameStrip(entity) {
  switch (entity?.kind ?? KIND.TANK) {
    case KIND.ROCKET_LAUNCHER: {
      const rack = Math.max(0, Math.min(18, entity.rocketRackCount ?? 18));
      return { strip: ROCKET_GAMEPLAY[Math.floor(rack / 7)] };
    }
    case KIND.COMMAND_CAR: return { strip: COMMAND_SIXTEEN_STRIP };
    case KIND.SCOUT_CAR: return { strip: SCOUT_SIXTEEN_STRIP };
    case KIND.TANK: return { strip: TANK_EIGHT_STRIP };
    default: return null;
  }
}

export function _infantryFrameStrip(entity, renderContext) {
  const context = renderContext ?? this._unitRenderContexts?.get(entity?.id) ?? {};
  switch (entity?.kind ?? KIND.RIFLEMAN) {
    case KIND.BINOCULARS:
    case KIND.RIFLEMAN: return { strip: scaledRifleman };
    case KIND.MACHINE_GUNNER: {
      const trench = context.occupiedTrench || Number(entity.occupiedTrenchId) > 0;
      return { strip: trench ? scaledMachineGunnerTrench : scaledMachineGunner };
    }
    case KIND.WARRIOR:
      if (context.occupiedTrench || Number(entity.occupiedTrenchId) > 0) return null;
      return selectFrameStripPage(swordPoses, entity, context);
    case KIND.PANZERFAUST:
      return selectPanzerfaustPage(launcherPoses, entity, context);
    default: return null;
  }
}

const swordPoses = { directionalPages: SWORD_DISCIPLE_PAGES.map(strip => ({ strip })) };
const launcherPoses = {
  directionalPages: PANZERFAUST_COMBINED_PAGES.map(source => ({ strip: scaleDirectionalInfantryStrip(source) })),
};
