import { bowFull16Frame } from './bow_full16_animation.js';
import { unitLoopFrame, unitFiringPhase } from "./unit_animation_timing.js";
import {panzerfaustCardinalFrame} from './panzerfaust_cardinal_animation.js';
import {supportRecoilOffset,supportRecoilGroundOffset} from './directional_support_recoil.js';
import {machineGunnerHumanFrame} from "./machine_gunner_human_animation.js";
import { riflemanEightFrame } from "./rifleman_eight_animation.js";
import {infantryPoseFrame} from "./infantry_pose_animation.js";
import { riflemanPoseFrame } from "./rifleman_pose_animation.js";
import { updateUprightUnitSprite } from "../upright_unit_sprite.js";
import { sharedFrameTexture } from "./frame_texture_cache.js";
import { tankEightDirection, updateTankEightParts, destroyTankEightParts } from "./tank_eight_animation.js";
import { teamPaintTextureFor } from "./team_paint.js";
import { unitTeamColor } from "./unit_team_color.js";
import { updateItemRadiance, destroyItemRadiance } from "../item_radiance.js";
import { goldenAttackTrailFrame } from "./golden_attack_strip.js";
import { INFANTRY_TRENCH, infantryTrenchScaleRatio } from "../../config.js";
import { KIND, SETUP, STATE } from "../../protocol.js";
import { hexToInt, lightenColor } from "../shared.js";
import { rigContainerScale } from "./animation.js";
import { applyWorldYDepth } from "../world_y_depth.js";
import { infantryFrameAlignmentY, infantryGroundShadowAlignmentY, infantryGroundAnchor, infantryTrenchFrameTuning, isDirectionalInfantryStrip } from './infantry_ground_alignment.js';

export function infantryModelFor(renderer, entity) {
  if (entity.kind === KIND.PANZERFAUST || (entity.kind === KIND.RIFLEMAN && entity.panzerfaustLoaded &&
      (!entity.setupState || entity.setupState === SETUP.PACKED)))
    return renderer._panzerfaust3dExperiment;
  if (entity.kind === KIND.BINOCULARS || entity.kind === KIND.RIFLEMAN || entity.kind === KIND.MACHINE_GUNNER)
    return renderer._rifleman3dExperiment;
  return null;
}

export function renderFrameStripUnit(renderer, entity, strip, texture, options = {}) {
  if (!strip || !options.poolName || !options.layerName) return null;
  const model = !options.visualReview && !options.silhouetteShadow && infantryModelFor(renderer, entity);
  if (model) return model.render(renderer, entity, options);
  if (!texture) return null;
  const pool = renderer._liveRigPools?.[options.poolName];
  if (!pool) return null;
  const renderContext = options.renderContext || {};
  const sourceTexture = texture;
  if (strip.teamPaint) texture = teamPaintTextureFor(texture, unitTeamColor(renderContext.teamColor, entity.kind));
  if (typeof options.alpha === "number") renderContext.shotRevealAlpha = options.alpha;

  let instance = pool.get(entity.id);
  const continuedRifleState=instance?.strip?.panzerfaustFamilyId&&instance.strip.panzerfaustFamilyId===strip.panzerfaustFamilyId?{cardinalRifleTarget:instance.cardinalRifleTarget,cardinalRifleReadyAt:instance.cardinalRifleReadyAt}:null;
  const continuedBowState=instance?.strip?.bowCandidateFamily&&instance.strip.bowCandidateFamily===strip.bowCandidateFamily?{bowTarget:instance.bowTarget,bowDrawStartedAt:instance.bowDrawStartedAt}:null;
  if (instance && !instance.matchesFrameStripUnit?.(entity.kind, strip, texture)) {
    instance.destroy?.();
    pool.delete(entity.id);
    instance = null;
    renderer._recordRenderDiagnostic?.(`renderer.frameStrip.instance.rebuilt.${options.poolName}`);
  }
  if (!instance) {
    instance = new FrameStripUnitInstance(
      entity.kind,
      strip,
      texture,
      renderer._rigPixiFactory ?? createDefaultFrameStripPixiFactory(),
      options.silhouetteShadow === true,
      sourceTexture,
    );
    if(continuedRifleState)Object.assign(instance,continuedRifleState);
    if(continuedBowState)Object.assign(instance,continuedBowState);
    renderer._recordRenderDiagnostic?.(`renderer.frameStrip.instance.created.${options.poolName}`);
    renderer._recordRenderDiagnostic?.("renderer.pixi.displayObject.created.frameStripContainer");
    renderer._recordRenderDiagnostic?.("renderer.pixi.displayObject.created.frameStripSprite");
  } else {
    renderer._recordRenderDiagnostic?.(`renderer.frameStrip.instance.reused.${options.poolName}`);
  }

  pool.set(entity.id, instance);
  renderer._seen[options.poolName]?.add(entity.id);
  const layer = renderer.layers[options.layerName];
  if (!instance.container.parent && layer) layer.addChild(instance.container);
  instance.update(entity, renderContext, {
    alpha: options.alpha,
    shadowOffset: options.shadowOffset,
    mapTiltDegrees: renderer._mapTiltDegrees || 0,
    diagnostics: (label, amount = 1) => renderer._recordRenderDiagnostic?.(label, amount),
  });
  if (instance.groundShadow) instance.groundShadow.visible = !renderer._night;
  if (strip.tankDirectionalParts && !instance.silhouetteShadow) {
    updateTankEightParts(renderer, instance, entity, renderContext);
  } else {
    updateUprightUnitSprite(renderer, instance);
  }
  if (options.poolName === "liveUnitRigs") {
    instance.dissolve?.clear();
    instance.lastPose = entity.daoMaster && !renderContext.occupiedTrench
      ? { kind: entity.kind, owner: entity.owner, master: true } : null;
  }
  updateTrenchMask(instance, renderContext);
  return instance;
}

export function frameStripDirectionIndex(facing, firstFacing, bearingCount) {
  const bearing = Math.round((facing - firstFacing) / (2 * Math.PI) * bearingCount);
  return ((bearing % bearingCount) + bearingCount) % bearingCount;
}

export function frameStripFrameIndex(strip, entity, nowOrContext = 0, animationState = null) {
  if (strip?.tankDirectionalParts) return tankEightDirection(entity.facing, strip.directional.directionCount);
  const idleFrame = validFrame(strip, strip?.idleFrame ?? 0);
  if (strip?.warAdeptThrust) {
    const context = typeof nowOrContext === "object" && nowOrContext !== null ? nowOrContext : {};
    return warAdeptThrustFrameIndex(strip, entity, context) ?? idleFrame;
  }
  const renderContext = typeof nowOrContext === "object" && nowOrContext !== null ? nowOrContext : {};
  if (strip?.bowFull16) {
    const context = typeof nowOrContext === "number" ? { now: nowOrContext } : renderContext;
    return bowFull16Frame(animationState || {}, entity, context, strip);
  }
  const now = typeof nowOrContext === "number" ? nowOrContext : renderContext.now;
  if (strip?.panzerfaustCardinalAnimation) return panzerfaustCardinalFrame(animationState || {strip}, entity, typeof nowOrContext === 'number' ? {now} : renderContext);
  if (strip?.mgHumanAnimation) return machineGunnerHumanFrame(strip, entity, typeof nowOrContext === "number" ? {now} : renderContext);
  if (strip?.riflemanEightAnimation) return riflemanEightFrame(strip, entity, typeof nowOrContext === "number" ? { now } : renderContext, animationState || {});
  if (strip?.infantryAnimation) {
    return infantryPoseFrame(animationState || {strip},entity,typeof nowOrContext === "number" ? {now} : renderContext);
  }
  if (strip?.poseSequence) {
    return riflemanPoseFrame(animationState || { strip }, entity,
      typeof nowOrContext === "number" ? { now } : renderContext);
  }
  if (strip?.directional) {
    const moving = frameStripEntityIsMoving(entity, renderContext);
    const firing = strip.directional.firingFrames > 0 && finite(renderContext.recoilProgress, 0) > 0
      && (!strip.firingWeaponKinds?.length || strip.firingWeaponKinds.includes(renderContext.recoilWeaponKind));
    const deploying = strip.directional.setupFrames > 0
      && (entity?.setupState === SETUP.SETTING_UP || entity?.setupState === SETUP.TEARING_DOWN);
    const facing = deploying && Number.isFinite(entity?.setupFacing) ? entity.setupFacing
      : (firing || !moving) && Number.isFinite(entity?.weaponFacing)
        ? entity.weaponFacing : finite(entity?.facing, 0);
    const bearingCount = Math.max(1, Math.trunc(finite(strip.directional.directionCount, strip.frameCount)));
    const firstFacing = finite(strip.directional.firstFacing, 0);
    const stored = strip.directional.storedDirections;
    const count = stored?.length || bearingCount;
    let direction = frameStripDirectionIndex(facing, firstFacing, bearingCount);
    if (stored?.length) {
      const turn = (facing - firstFacing) / (2 * Math.PI);
      const bearing = ((turn * bearingCount) % bearingCount + bearingCount) % bearingCount;
      let closest = Infinity;
      for (let i = 0; i < stored.length; i++) {
        const delta = Math.abs(bearing - stored[i]);
        const distance = Math.min(delta, bearingCount - delta);
        if (distance < closest) { closest = distance; direction = i; }
      }
    }
    if (strip.rocketRackFrames) return validFrame(strip, direction + count * (Math.max(0, Math.min(18, Math.round(entity.rocketRackCount ?? 18))) - strip.rocketRackOffset));
    // Partial directional support-weapon previews share the authoritative setup clock.
    if (strip.directional.setupFrames > 0) {
      const setup = entity?.setupState || SETUP.PACKED;
      if (setup === SETUP.SETTING_UP || setup === SETUP.TEARING_DOWN) {
        const progress = clamp01(finite(renderContext.setupVisual?.frameProgress,
          finite(renderContext.setupVisual?.prongFactor, 0)));
        const phase = Math.min(strip.directional.setupFrames - 1,
          Math.floor(progress * strip.directional.setupFrames));
        return validFrame(strip, strip.directional.setupStart + direction * strip.directional.setupFrames + phase);
      }
      if (setup !== SETUP.DEPLOYED) return validFrame(strip, direction);
      if (!firing) return validFrame(strip, strip.directional.deployedStart + direction);
    }
    if (firing) {
      const phase = Math.min(strip.directional.firingFrames - 1,
        Math.floor(unitFiringPhase(entity, renderContext.recoilPhase) * strip.directional.firingFrames));
      const offset = strip.directional.firingLayout === 'phase-major'
        ? phase * count + direction : direction * strip.directional.firingFrames + phase;
      return validFrame(strip, strip.directional.firingStart + offset);
    }
    const runCycle = strip.directional.runCycles?.[direction];
    if (moving && runCycle) {
      return validFrame(strip, runCycle.start + unitLoopFrame(entity, now, runCycle.frameMs, runCycle.count));
    }
    const poses = Math.max(0, Math.trunc(finite(strip.directional.runFrames, 0)));
    if (moving && poses > 0) {
      const phase = unitLoopFrame(entity, now, 1000 / Math.max(1, finite(strip.fps, 10)), poses);
      return validFrame(strip, finite(strip.directional.runStart, count) + direction * poses + phase);
    }
    const ready = strip.warAdeptCardinal
      ? !moving && (entity.targetId != null || entity.state === STATE.ATTACK)
      : renderContext.swordReadyNearEnemy === true;
    if (Number.isInteger(strip.directional.readyStart) && ready) {
      return validFrame(strip, strip.directional.readyStart + direction);
    }
    return direction;
  }
  const setupFrame = frameStripSetupFrameIndex(strip, entity, renderContext, idleFrame);
  if (setupFrame != null) return setupFrame;
  const windupFrame = frameStripWindupFrameIndex(strip, entity, idleFrame);
  if (windupFrame != null) return windupFrame;
  const setupFrames = validFrameList(strip, strip?.setupFrames);
  if (!frameStripEntityIsMoving(entity, renderContext)) {
    if (setupFrames.length === 0) {
      const firingFrame = frameStripFiringFrameIndex(strip, entity, renderContext, idleFrame);
      if (firingFrame != null) return firingFrame;
    }
    return idleFrame;
  }
  if (setupFrames.length === 0) {
    const firingFrame = frameStripFiringFrameIndex(strip, entity, renderContext, idleFrame);
    if (firingFrame != null) return firingFrame;
  }
  const frames = validFrameList(strip, strip?.movementFrames);
  if (frames.length === 0) return idleFrame;
  const fps = Math.max(1, finite(strip?.fps, 12));
  const frameDurationMs = 1000 / fps;
  return validFrame(strip, frames[unitLoopFrame(entity, now, frameDurationMs, frames.length)], idleFrame);
}

function frameStripWindupFrameIndex(strip, entity, fallback = 0) {
  const frames = validFrameList(strip, strip?.windupFrames);
  const progressField = strip?.windupProgressField;
  const rawProgress = typeof progressField === "string" ? entity?.[progressField] : null;
  if (frames.length === 0 || !Number.isFinite(rawProgress)) return null;
  const progress = clamp01(rawProgress);
  const index = Math.min(frames.length - 1, Math.floor(progress * frames.length));
  return validFrame(strip, frames[index], fallback);
}

function frameStripSetupFrameIndex(strip, entity, renderContext = {}, idleFrame = 0) {
  const setupFrames = validFrameList(strip, strip?.setupFrames);
  if (setupFrames.length === 0) return null;
  const setupState = entity?.setupState || SETUP.PACKED;
  if (setupState === SETUP.DEPLOYED) {
    const firingFrame = frameStripFiringFrameIndex(strip, entity, renderContext, idleFrame);
    if (firingFrame != null) return firingFrame;
    return validFrame(strip, strip?.deployedFrame ?? setupFrames[setupFrames.length - 1], idleFrame);
  }
  if (setupState !== SETUP.SETTING_UP && setupState !== SETUP.TEARING_DOWN) return null;
  const setupVisual = renderContext?.setupVisual ?? {};
  const progress = clamp01(finite(setupVisual.frameProgress, finite(setupVisual.prongFactor, 0)));
  const index = Math.min(setupFrames.length - 1, Math.floor(progress * setupFrames.length));
  return setupFrames[index];
}

export function warAdeptThrustFrameIndex(strip, entity, renderContext) {
  const phaseStart = frameStripFiringFrameIndex(strip, entity, renderContext);
  if (phaseStart == null) return null;
  const facing = finite(entity?.weaponFacing, finite(entity?.facing, 0));
  const bearing = frameStripDirectionIndex(facing, -Math.PI / 2, 16);
  const column = strip.thrustBearings.indexOf(bearing);
  return column < 0 ? null : phaseStart + column;
}

export function frameStripFiringFrameIndex(strip, entity, renderContext = {}, fallback = 0) {
  const firingFrames = validFrameList(strip, strip?.firingFrames);
  if (firingFrames.length === 0) return null;
  const firingWeaponKinds = Array.isArray(strip?.firingWeaponKinds) ? strip.firingWeaponKinds : [];
  if (
    firingWeaponKinds.length > 0 &&
    !firingWeaponKinds.includes(renderContext.recoilWeaponKind)
  ) {
    return null;
  }
  if (clamp01(finite(renderContext.recoilProgress, 0)) <= 0) return null;
  const phase = clamp01(finite(renderContext.recoilPhase, 0));
  const holdPhase = finite(strip?.firingFrameHoldPhase, 0);
  const framePhase = holdPhase > 0 && holdPhase < 1 ? phase / holdPhase : phase;
  if (holdPhase > 0 && holdPhase < 1 && phase >= holdPhase) return null;
  const index = Math.min(firingFrames.length - 1, Math.floor(unitFiringPhase(entity, framePhase) * firingFrames.length));
  return validFrame(strip, firingFrames[index], fallback);
}

export function frameStripVisualFacing(stripOrEntity, maybeEntity = null, renderContext = null, frameIndex = null) {
  const strip = maybeEntity ? stripOrEntity : null;
  // Oblique directional art already contains the view of the upright body.
  if (strip?.directional || strip?.uprightBillboard) return 0;
  const entity = maybeEntity ?? stripOrEntity;
  const resolvedFrame = frameIndex ?? frameStripFrameIndex(strip, entity, renderContext ?? {});
  const facingOffset = frameStripFacingOffset(strip, resolvedFrame);
  const moving = frameStripEntityIsMoving(entity, renderContext);
  const setupState = entity?.setupState || SETUP.PACKED;
  if (strip?.packedFacing === "body" && setupState === SETUP.PACKED && !moving && Number.isFinite(entity?.facing)) {
    return entity.facing;
  }
  if (strip && setupState !== SETUP.PACKED) {
    const setupForwardAngle = finite(strip.setupForwardAngle, 0);
    if (Number.isFinite(entity?.weaponFacing)) return entity.weaponFacing - setupForwardAngle;
    if (Number.isFinite(entity?.facing)) return entity.facing - setupForwardAngle;
  }
  const firingFrames = validFrameList(strip, strip?.firingFrames);
  if (firingFrames.includes(resolvedFrame) && Number.isFinite(entity?.weaponFacing)) {
    return entity.weaponFacing + facingOffset;
  }
  if (frameStripUsesMovementFrames(strip, entity, renderContext) && Number.isFinite(entity?.facing)) {
    return entity.facing + finite(strip?.movementFacingOffset, facingOffset);
  }
  if (!moving && Number.isFinite(entity?.weaponFacing)) return entity.weaponFacing + facingOffset;
  return finite(entity?.facing, 0) + facingOffset;
}

function frameStripFacingOffset(strip, frameIndex) {
  const baseOffset = finite(strip?.facingOffset, 0);
  const firingFrames = validFrameList(strip, strip?.firingFrames);
  if (firingFrames.includes(frameIndex)) return finite(strip?.firingFacingOffset, baseOffset);
  return baseOffset;
}

export function frameStripWorldScale(strip, entity, renderContext = null, frameIndex = null) {
  const baseScale = Math.max(0.01, finite(strip?.worldScale, 1));
  if (strip?.firingWorldScale && strip.firingFrames?.includes(
    frameIndex ?? frameStripFrameIndex(strip, entity, renderContext ?? {}))) {
    return Math.max(0.01, finite(strip.firingWorldScale, baseScale));
  }
  if (frameStripUsesMovementFrames(strip, entity, renderContext)) {
    return Math.max(0.01, finite(strip?.movementWorldScale, baseScale));
  }
  if (!renderContext?.occupiedTrench || !strip?.trenchOccupant || !strip.infantryVisualScale) return baseScale;
  const frame = frameIndex ?? frameStripFrameIndex(strip, entity, renderContext);
  return baseScale * infantryTrenchScaleRatio(strip.unit, infantryTrenchFrameTuning(strip, frame, renderContext));
}

export function frameStripSpriteOffset(strip, frameIndex, renderContext = {}, entity = null) {
  if (strip?.frameOrigins) {
    const [originX, originY] = strip.frameOrigins[frameIndex];
    const kick = supportRecoilOffset(strip, frameIndex, renderContext);
    const translation = infantryTrenchFrameTuning(strip, frameIndex, renderContext);
    const worldScale = strip.worldScale * infantryTrenchScaleRatio(strip.unit, translation);
    const containerScale = translation ? rigContainerScale(renderContext) : 1;
    return {
      x: (strip.frameWidth * strip.anchorX - originX) * worldScale + kick.x + (translation?.x ?? 0) / containerScale,
      y: (strip.frameHeight * strip.anchorY - originY) * worldScale + kick.y
        + infantryFrameAlignmentY(strip, frameIndex, renderContext) + (translation?.y ?? 0) / containerScale,
    };
  }
  const defaultForwardPx = finite(strip?.originForwardPx, 0);
  const windupFrames = validFrameList(strip, strip?.windupFrames);
  const forwardPx = windupFrames.includes(frameIndex)
    ? finite(strip?.windupOriginForwardPx, defaultForwardPx)
    : defaultForwardPx;
  const firingPose = strip?.firingFrames?.includes(frameIndex);
  const poseForwardPx = firingPose ? finite(strip?.firingOriginForwardPx, forwardPx) : forwardPx;
  const lateralPx = firingPose
    ? finite(strip?.firingOriginLateralPx, finite(strip?.originLateralPx, 0))
    : finite(strip?.originLateralPx, 0);
  const firingFrames = validFrameList(strip, strip?.firingFrames);
  const recoilPx = firingFrames.includes(frameIndex) ? Math.max(0, finite(strip?.firingRecoilPx, 0)) : 0;
  // The overhead attack art faces local +Y. Move the whole pose through anticipation,
  // drive, extension and recovery without changing the authoritative entity position.
  let lunge = 0;
  if (strip?.firingLungePx > 0 && firingFrames.includes(frameIndex) && renderContext.recoilProgress > 0) {
    const holdPhase = finite(strip?.firingFrameHoldPhase, 0);
    const phase = unitFiringPhase(entity, finite(renderContext.recoilPhase, 0) / (holdPhase > 0 && holdPhase < 1 ? holdPhase : 1));
    let start, end, from, to;
    if (phase < 0.2) { start = 0; end = 0.2; from = 0; to = -0.18; }
    else if (phase < 0.5) { start = 0.2; end = 0.5; from = -0.18; to = 1; }
    else if (phase < 0.7) { start = 0.5; end = 0.7; from = 1; to = 1; }
    else { start = 0.7; end = 1; from = 1; to = 0; }
    const t = (phase - start) / (end - start);
    lunge = (from + (to - from) * t * t * (3 - 2 * t)) * Math.max(0, finite(strip?.firingLungePx, 0));
  }
  return { x: poseForwardPx - recoilPx, y: lateralPx + lunge };
}

function createDefaultFrameStripPixiFactory(pixi = globalThis.PIXI) {
  return {
    createContainer: () => new pixi.Container(),
    createRectangle: (x, y, width, height) => new pixi.Rectangle(x, y, width, height),
    createTexture: (source, rectangle) => new pixi.Texture({ source, frame: rectangle }),
    createSprite: (spriteTexture) => new pixi.Sprite(spriteTexture),
    createGraphics: () => new pixi.Graphics(),
    createShadowBlur: () => new pixi.BlurFilter({ strength: 2, quality: 4, resolution: 2, clipToViewport: false }),
  };
}

class FrameStripUnitInstance {
  constructor(kind, strip, texture, pixiFactory, silhouetteShadow = false, sourceTexture = texture) {
    this.kind = kind;
    this.strip = strip;
    this.texture = texture;
    this._pixiFactory = pixiFactory;
    this.container = pixiFactory.createContainer();
    this.frameTextures = [];
    this.itemGlowFrames = [];
    this._frameIndex = -1;
    this._destroyed = false;
    this.silhouetteShadow = silhouetteShadow;
    if (silhouetteShadow) {
      this.shadowBlur = pixiFactory.createShadowBlur();
      this.container.filters = [this.shadowBlur];
    }

    const frameWidth = Math.max(1, finite(strip.frameWidth, 1));
    const frameHeight = Math.max(1, finite(strip.frameHeight, 1));
    const frameCount = Math.max(1, Math.trunc(finite(strip.frameCount, 1)));
    const baseTexture = texture.source;
    const columns = Math.max(1, Math.trunc(finite(strip.frameColumns, frameCount)));
    for (let i = 0; i < frameCount; i += 1) {
      const x = (i % columns) * frameWidth, y = Math.floor(i / columns) * frameHeight;
      this.frameTextures.push(sharedFrameTexture(pixiFactory, baseTexture, x, y, frameWidth, frameHeight));
      if (strip.teamPaint && !silhouetteShadow) {
        this.itemGlowFrames.push(sharedFrameTexture(pixiFactory, sourceTexture.source, x, y, frameWidth, frameHeight));
      }
    }

    if (strip.groundContactShadow && !silhouetteShadow) {
      this.groundShadow = pixiFactory.createGraphics();
      const contacts=strip.groundContactPointsByFrame?.[0]??strip.groundContactPoints;
      if(contacts){
        for(const p of contacts)this.groundShadow.ellipse(p.x,p.y,p.rx,p.ry);
        this.groundShadow.fill({color:0x000000,alpha:.28});
      }else this.groundShadow.ellipse(0, 0, 7, 2.5).fill({ color: 0x000000, alpha: 0.28 });
      this.container.addChild(this.groundShadow);
    }
    this.sprite = pixiFactory.createSprite(this.frameTextures[0]);
    this.sprite.anchor?.set?.(finite(strip.anchorX, 0.5), finite(strip.anchorY, 0.5));
    this.sprite.position?.set?.(0, 0);
    this.container.addChild(this.sprite);
    this.trailTextures = [];
    if (strip.attackTrail && !silhouetteShadow) {
      for (let i = 0; i < strip.attackTrail.frameCount; i += 1) {
        this.trailTextures.push(sharedFrameTexture(pixiFactory, baseTexture,
          i * frameWidth, strip.attackTrail.row * frameHeight, frameWidth, frameHeight));
      }
      this.trailSprite = pixiFactory.createSprite(this.trailTextures[0]);
      this.trailSprite.anchor?.set?.(0.5, 0.5);
      this.trailSprite.visible = false;
      this.container.addChild(this.trailSprite);
    }
  }

  matchesFrameStripUnit(kind, strip, texture) {
    return this.kind === kind && this.strip === strip && this.texture === texture;
  }

  update(entity, renderContext = {}, options = {}) {
    if (this._destroyed) return;
    this.container.visible = true;
    this.container.alpha = (renderContext.shotRevealAlpha ?? options.alpha ?? 1)
      * (this.silhouetteShadow ? 0.25 : 1);
    const ground = isDirectionalInfantryStrip(this.strip)
      ? infantryGroundAnchor(entity, renderContext, this.strip) : entity;
    this.groundAnchor = ground;
    setPoint(this.container.position,
      finite(ground.x, 0) + finite(options.shadowOffset?.x, 0),
      finite(ground.y, 0) + finite(options.shadowOffset?.y, 0));
    applyWorldYDepth(this.container, entity);
    const scale = rigContainerScale(renderContext);
    setPoint(this.container.scale, scale, scale);
    const frameIndex = frameStripFrameIndex(this.strip, entity, renderContext, this);
    if(this.groundShadow&&(this.strip.groundContactPoints||this.strip.groundContactPointsByFrame)){
      if(this.strip.groundContactPointsByFrame&&this._contactFrame!==frameIndex){
        this.groundShadow.clear();
        for(const p of this.strip.groundContactPointsByFrame[frameIndex])this.groundShadow.ellipse(p.x,p.y,p.rx,p.ry);
        this.groundShadow.fill({color:0x000000,alpha:.28});
        this._contactFrame=frameIndex;
      }
      const kick=supportRecoilGroundOffset(this.strip,frameIndex,renderContext);
      setPoint(this.groundShadow.position,kick.x,kick.y + infantryGroundShadowAlignmentY(this.strip,frameIndex,renderContext,options.mapTiltDegrees));
      const contactFacing = this.strip.groundContactFacingByFrame?.[frameIndex];
      this.groundShadow.rotation=Number.isFinite(contactFacing)?contactFacing:
        this.strip.directional.firstFacing+this.strip.frameDirections[frameIndex]*Math.PI*2/this.strip.directional.directionCount;
    }
    this.container.rotation = frameStripVisualFacing(this.strip, entity, renderContext, frameIndex);
    if (frameIndex !== this._frameIndex) {
      this.sprite.texture = this.frameTextures[frameIndex] ?? this.frameTextures[0];
      this.itemGlowTexture = this.itemGlowFrames[frameIndex] ?? null;
      this._frameIndex = frameIndex;
    }

    const worldScale = frameStripWorldScale(this.strip, entity, renderContext, frameIndex);
    setPoint(this.sprite.scale, worldScale, worldScale);
    const spriteOffset = frameStripSpriteOffset(this.strip, frameIndex, renderContext, entity);
    if (this.strip.trenchOccupant && renderContext.occupiedTrench) {
      spriteOffset.y += INFANTRY_TRENCH.sinkPx * (this.strip.infantryVisualScale ?? 1);
    }
    if (this.strip.riflemanEightAnimation || this.strip.mgHumanAnimation || this.strip.panzerfaustCardinalAnimation || this.strip.directional?.setupFrames > 0) {
      const top = this.strip.poseGeometry.frameBounds[frameIndex].y;
      this.visualTopY = ground.y + ((top - this.strip.anchorY * this.strip.frameHeight) * worldScale + spriteOffset.y) * scale;
    } else if (this.strip.poseSequence) {
      const top = this.strip.infantryAnimation ? this.strip.poseGeometry.frameBounds[frameIndex].y : this.strip.poseGeometry.topByDirection[this.poseDirection];
      this.visualTopY = ground.y + ((top - this.strip.anchorY * this.strip.frameHeight) * worldScale + spriteOffset.y) * scale;
    } else if (this.strip.poseGeometry?.frameBounds?.[frameIndex]) {
      const top = this.strip.poseGeometry.frameBounds[frameIndex].y;
      this.visualTopY = ground.y + ((top - this.strip.anchorY * this.strip.frameHeight) * worldScale + spriteOffset.y) * scale;
    }
    setPoint(this.sprite.position, spriteOffset.x, spriteOffset.y);
    this.sprite.alpha = 1;
    this.sprite.tint = this.silhouetteShadow ? 0x000000 : this.strip.teamPaint ? 0xffffff : tintForSlot(this.strip.tintSlot, renderContext);
    this.sprite.visible = true;
    updateItemRadiance(this, entity, renderContext.now || 0);
    if (this.trailSprite) {
      const trailFrame = goldenAttackTrailFrame(this.strip, renderContext, entity);
      this.trailSprite.visible = trailFrame != null;
      if (trailFrame != null) {
        this.trailSprite.texture = this.trailTextures[trailFrame];
        const effectScale = this.strip.attackTrail.scale || 1;
        const center = this.strip.attackTrail.centers?.[trailFrame] || [this.strip.frameWidth / 2, this.strip.frameHeight / 2];
        const sourceCenter = this.strip.attackTrail.sourceCenters?.[trailFrame] || center;
        setPoint(this.trailSprite.scale, worldScale * effectScale, worldScale * effectScale);
        setPoint(this.trailSprite.position,
          spriteOffset.x + ((center[0] - this.strip.frameWidth / 2) - (sourceCenter[0] - this.strip.frameWidth / 2) * effectScale) * worldScale,
          spriteOffset.y + ((center[1] - this.strip.frameHeight / 2) - (sourceCenter[1] - this.strip.frameHeight / 2) * effectScale) * worldScale);
        this.trailSprite.tint = 0xffffff;
      }
    }
    options.diagnostics?.("renderer.frameStrip.redraw.completed");
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    destroyTankEightParts(this);
    destroyItemRadiance(this);
    this.shadowBlur?.destroy?.();
    this.container.parent?.removeChild?.(this.container);
    this.sprite.mask = null;
    if (this.uprightMesh) this.uprightMesh.mask = null;
    this.trenchMask?.destroy?.();
    this.trenchMask = null;
    this.sprite?.destroy?.({ texture: false, textureSource: false });
    this.trailSprite?.destroy?.({ texture: false, textureSource: false });
    // Frame textures are shared per source (frame_texture_cache.js); never destroy them here.
    this.trailTextures = [];
    this.frameTextures = [];
    this.itemGlowFrames = [];
    this.container.destroy?.({ children: true });
  }
}

function tintForSlot(slot, context) {
  const team = Number.isFinite(context.teamColor) ? context.teamColor : hexToInt(context.teamColor);
  if (slot === "team") return team;
  if (slot === "team-light") return lightenColor(team, 0.18);
  if (slot === "team-light-soft") return lightenColor(team, 0.1);
  if (typeof slot === "string" && /^#[0-9a-f]{6}$/i.test(slot)) return hexToInt(slot);
  return 0xffffff;
}

function validFrame(strip, frame, fallback = 0) {
  const count = Math.max(1, Math.trunc(finite(strip?.frameCount, 1)));
  const value = Math.trunc(finite(frame, fallback));
  if (value < 0 || value >= count) return Math.trunc(finite(fallback, 0));
  return value;
}

function validFrameList(strip, frames) {
  if (!Array.isArray(frames)) return [];
  const count = Math.max(1, Math.trunc(finite(strip?.frameCount, 1)));
  const out = [];
  for (const frame of frames) {
    if (!Number.isFinite(frame)) continue;
    const value = Math.trunc(frame);
    if (value >= 0 && value < count) out.push(value);
  }
  return out;
}

function frameStripUsesMovementFrames(strip, entity, renderContext = null) {
  if (!frameStripEntityIsMoving(entity, renderContext)) return false;
  const movementFrames = validFrameList(strip, strip?.movementFrames);
  if (movementFrames.length === 0) return false;
  const setupFrames = validFrameList(strip, strip?.setupFrames);
  if (setupFrames.length === 0) return true;
  const setupState = entity?.setupState || SETUP.PACKED;
  return setupState !== SETUP.DEPLOYED && setupState !== SETUP.SETTING_UP && setupState !== SETUP.TEARING_DOWN;
}

export function frameStripEntityIsMoving(entity, renderContext = null) {
  if (entity?.state !== STATE.MOVE && entity?.state !== STATE.ATTACK && entity?.state !== STATE.IDLE) return false;
  if (typeof renderContext?.frameStripMoving === "boolean") return renderContext.frameStripMoving;
  if (Number.isFinite(renderContext?.frameStripMovementActivity)) {
    return renderContext.frameStripMovementActivity > 0.01;
  }
  return entity?.state === STATE.MOVE;
}

function clamp01(value) {
  return Math.max(0, Math.min(1, finite(value, 0)));
}

function setPoint(point, x, y) {
  if (point?.set) point.set(x, y);
  else if (point) {
    point.x = x;
    point.y = y;
  }
}

function finite(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

// The mask stays in ground coordinates; both normal and prewarped body quads
// disappear below the near lip without clipping the ground shadow.
function updateTrenchMask(instance, context) {
  if (!instance.strip.trenchOccupant) return;
  const occupied = context.occupiedTrench;
  if (occupied && !instance.silhouetteShadow && !instance.trenchMask) {
    const mask = instance._pixiFactory.createGraphics();
    mask.rect(-100, -150, 200, 150 + INFANTRY_TRENCH.clipY).fill({ color: 0xffffff });
    instance.container.addChild(mask);
    instance.trenchMask = mask;
  }
  const mask = occupied && !instance.silhouetteShadow ? instance.trenchMask : null;
  instance.sprite.mask = mask;
  if (instance.uprightMesh) instance.uprightMesh.mask = mask;
  if (instance.trenchMask) instance.trenchMask.visible = Boolean(mask);
}
