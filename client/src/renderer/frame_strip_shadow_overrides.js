import { fitsModelShadow } from "./model_lighting.js";
import { infantryGroundAnchor, infantryFrameAlignmentY } from './rigs/infantry_ground_alignment.js';
import { KIND } from '../protocol.js';
import {selectFrameStripPage} from './rigs/frame_strip_page_selection.js';
import {directionalInfantryGroundOffset} from '../config.js';
import {supportRecoilDistance} from './rigs/directional_support_recoil.js';
import { frameStripFrameIndex } from './rigs/frame_strip_runtime.js';
import { rigContainerScale } from './rigs/animation.js';
import { liveFrameStripEntryFor, liveFrameStripKeyForEntity } from './rigs/frame_strip_routing.js';
import { liveRigKeyForEntity } from './rigs/live_routing.js';

// Resolve model-derived occluders on the body's snapshot-aware pose clock.
export function frameStripShadowOverrides(renderer, entities, overrides, state, colorByOwner) {
  const result = new Map();
  const atlasShadow = fitsModelShadow(renderer._map?.sun);
  for (const entity of entities) {
    if (renderer._experimentalGraphicsEnabled && renderer._kjExperiment?.supports(entity.kind)) {
      // Otherwise let the world pass use its normal unit proxies. Workers
      // and planes have no default box in that pass.
      if (atlasShadow) result.set(entity.id, { volumes: [] });
      else if (entity.kind === KIND.WORKER || entity.kind === KIND.SCOUT_PLANE) {
        const volumes = entity.kind === KIND.WORKER
          ? [{ center: [0, 0, 15], size: [12, 12, 30] }]
          : [{ center: [0, 0, 30], size: [52, 8, 6] }, { center: [4, 0, 30], size: [12, 60, 4] }];
        result.set(entity.id, { volumes, facing: entity.facing ?? 0 });
      }
      continue;
    }
    const override = overrides.get(entity.kind) || overrides.get(liveRigKeyForEntity(entity));
    const experimentalVehicle = renderer._experimentalTankFrameStrip?.(entity);
    const liveEntry = liveFrameStripEntryFor(renderer, liveFrameStripKeyForEntity(entity));
    if (!override && !liveEntry && !experimentalVehicle && !renderer._experimentalRiflemanFrameStrip?.(entity) && !renderer._experimentalMortarFrameStrip?.(entity) && !renderer._experimentalAntiTankFrameStrip?.(entity)) continue;
    const context = renderer._rigRenderContextFor(entity, colorByOwner, state);
    if (renderer._rifleman3dExperiment && renderer._experimentalGraphicsEnabled &&
        entity.kind === KIND.MACHINE_GUNNER && !context.occupiedTrench) {
      const progress = context.setupVisual.frameProgress;
      const volumes = [
        { center: [0, 0, 14], size: [10, 13, 28], yaw: 0, pitch: 0 },
        { center: [2, 0, 32], size: [8, 8, 9], yaw: 0, pitch: 0 },
      ];
      if (progress > 0) {
        volumes.push({ center: [17, 0, 26], size: [30 * progress, 4, 4], yaw: 0, pitch: 0 });
        for (const side of [-1, 0, 1]) {
          volumes.push({ center: [side ? 11 : 22, side * 6, 13], size: [2, 2, 26 * progress], yaw: 0, pitch: 0 });
        }
      }
      result.set(entity.id, { volumes, groundOffsetY: infantryGroundAnchor(entity, context).y - entity.y,
        facing: (progress ? entity.weaponFacing : entity.facing) ?? entity.facing ?? 0 });
      continue;
    }
    // Routing can change during launcher recovery before the body updates its
    // cached context. Select the same strip as the body using this frame's recoil.
    if (entity.kind !== KIND.BOW_NOVICE
      && override?.directionalPages?.every(page => !page.strip.shadowVolumesByFrame)) continue;
    if(override?.directionalPages || liveEntry?.directionalPages || entity.kind==='warrior' || entity.kind==='panzerfaust' || entity.kind==='anti_tank_gun')context.frameStripMoving=renderer._frameStripMovementVisual(entity,state).moving;
    const selectedOverride = selectFrameStripPage(override, entity, context);
    const strip = (selectedOverride || experimentalVehicle || renderer._experimentalAntiTankFrameStrip?.(entity,context) || renderer._experimentalMortarFrameStrip?.(entity,context) || renderer._experimentalRiflemanFrameStrip?.(entity, context) || selectFrameStripPage(liveEntry, entity, context))?.strip;
    if (selectedOverride && strip?.unit === KIND.BOW_NOVICE && strip.suppressNativeShadow && !strip.shadowVolumesByFrame) {
      // An empty volume list suppresses the default GPU proxy for this override.
      result.set(entity.id, { volumes: [] });
      continue;
    }
    if (!strip?.shadowVolumesByFrame) continue;
    context.frameStripMoving = renderer._frameStripMovementVisual(entity, state).moving;
    const instance = renderer._liveRigPools?.liveUnitRigs?.get(entity.id);
    const frame = frameStripFrameIndex(strip, entity, context, instance || {});
    let source = strip.shadowVolumesByFrame[frame];
    if (!source) continue;
    const kick=supportRecoilDistance(strip,context);
    if(kick)source=source.map(part=>({...part,center:[part.center[0]-kick,part.center[1],part.center[2]]}));
    const scale = rigContainerScale(context);
    const volumes = scale === 1 ? source : source.map(part => ({
      ...part, center: part.center.map(v => v * scale), size: part.size.map(v => v * scale),
    }));
    if (strip.shadowWorldSpace) {
      const ground=infantryGroundAnchor(entity,context,strip);
      const yScale=Math.cos((renderer._mapTiltDegrees||0)*Math.PI/180);
      const registration=infantryFrameAlignmentY(strip,frame,context)*scale/Math.max(.01,yScale);
      result.set(entity.id,{volumes,groundOffsetY:ground.y-entity.y+registration,facing:0});
      continue;
    }
    const spec = strip.directional;
    const direction = strip.frameDirections?.[frame] ?? (frame < spec.runStart ? Math.floor(frame / spec.idleFrames)
      : frame < spec.firingStart ? Math.floor((frame - spec.runStart) / spec.runFrames)
        : Math.floor((frame - spec.firingStart) / spec.firingFrames));
    result.set(entity.id, { volumes, groundOffsetY: directionalInfantryGroundOffset(entity,context.occupiedTrench,context), facing: spec.firstFacing + direction * Math.PI * 2 / spec.directionCount });
  }
  return result;
}
