import { selectFrameStripPage } from "./frame_strip_page_selection.js";
import { frameStripMovementVisual } from "../frame_strip_movement.js";
import { KIND } from "../../protocol.js";
import { createLiveFrameStrips, liveFrameStripKeyForEntity } from "./frame_strip_routing.js";
import { createLivePngRigAtlases } from "./png_routing.js";
import { createLiveRigDefinitions, LOADED_RIFLEMAN_RIG_KEY } from "./live_routing.js";
import { frameStripFrameIndex, frameStripVisualFacing, frameStripSpriteOffset, frameStripWorldScale } from "./frame_strip_runtime.js";
import { createRigAnimationStage, createRigRenderContext, sampleRigAnimationInto } from "./animation.js";
import { resolvePngSpriteTransform } from "./png_transform.js";
import { supportWeaponSetupVisual } from "../support_weapon_setup_visual.js";

const ICON_PADDING_SCALE = 1.05;

// Injected into the canvas minimap by the host. Production poses drive cached raster layers;
// neither image decoding nor SVG generation depends on an entity, angle, or recoil sample.
export function createMinimapAnimation() {
  const strips = createLiveFrameStrips(), atlases = createLivePngRigAtlases();
  const definitions = createLiveRigDefinitions();
  const motion = new Map(), frameInstances = new Map();
  const records = new Map(), layers = new Map(), stages = new Map();
  const sprites = new Map([...atlases].map(([kind, atlas]) => {
    // Declared blank atlas cells contain no pixels. Exclude them before preparing images or
    // compiling poses; the visible hull, turret and independently recoiling barrel remain.
    const blankCells = new Set(atlas.grid?.normalization?.blankCells || []);
    return [kind, atlas.sprites.filter(sprite => sprite.frame && !blankCells.has(sprite.sourceCell))
      .sort((a, b) => a.drawOrder - b.drawOrder)];
  }));
  // Part names are stable; build each once instead of per entity per frame.
  const spriteParts = new Map([...sprites].map(([kind, list]) => [kind, list.map(sprite => `sprite:${sprite.id}`)]));
  const frameParts = new Map();
  const framePart = (prefix, frame) => {
    let names = frameParts.get(prefix);
    if (!names) frameParts.set(prefix, names = []);
    return names[frame] ??= `${prefix}:${frame}`;
  };
  const keyFor = kind => kind === KIND.PANZERFAUST ? LOADED_RIFLEMAN_RIG_KEY : kind;
  let state = {}, now = 0;
  return {
    beginFrame(entities, nextState, nextNow) {
      state = nextState; now = nextNow; layers.clear();
      const ids = new Set(entities.map(entity => entity.id));
      for (const cache of [records, motion, frameInstances]) {
        for (const id of cache.keys()) if (!ids.has(id)) cache.delete(id);
      }
    },
    // The deployment audit enumerates both ranks. Live and export callers know
    // which rank is present and only need that animation's frames.
    parts(kind, daoMaster) {
      const strip = strips.get(keyFor(kind));
      if (strip) {
        const master = [KIND.WIND_ADEPT, KIND.WAR_ADEPT, KIND.MAGIC_ADEPT].includes(kind)
          ? strips.get(liveFrameStripKeyForEntity({ kind, daoMaster: true })) : null;
        const masterParts = master && daoMaster !== false
          ? Array.from({ length: master.frameCount }, (_, i) => `master:frame:${i}`) : [];
        if (master && daoMaster) return masterParts;
        const parts = strip.directionalStrips
          ? strip.directionalStrips.flatMap((page, index) => Array.from({ length: page.frameCount }, (_, i) => `page:${index}:frame:${i}`))
          : Array.from({ length: strip.frameCount }, (_, i) => `frame:${i}`);
        if (kind === KIND.PANZERFAUST) parts.push(...Array.from(
          { length: strips.get(KIND.RIFLEMAN).frameCount }, (_, i) => `unloaded-frame:${i}`));
        parts.push(...masterParts);
        return parts;
      }
      return sprites.get(kind)?.map(sprite => `sprite:${sprite.id}`) ?? null;
    },
    layers(entity) {
      if (layers.has(entity.id)) return layers.get(entity.id);
      let strip = strips.get(liveFrameStripKeyForEntity(entity));
      const entries = sprites.get(entity.kind);
      if (!strip && !entries) return null;
      const setupVisual = supportWeaponSetupVisual(entity, records, now);
      const context = createRigRenderContext(entity, { state, now, setupVisual });
      let result;
      if (strip) {
        context.frameStripMoving = frameStripMovementVisual(entity, state, motion, now).moving;
        let pageIndex = null;
        if (strip.directionalStrips) {
          const family = strip.directionalStrips;
          strip = selectFrameStripPage({ directionalPages: family.map(page => ({ strip: page })) }, entity, context).strip;
          pageIndex = family.indexOf(strip);
        }
        let instance = frameInstances.get(entity.id);
        if (!instance) frameInstances.set(entity.id, instance = {});
        const frame = frameStripFrameIndex(strip, entity, context, instance);
        const rotation = frameStripVisualFacing(strip, entity, context, frame);
        const offset = frameStripSpriteOffset(strip, frame, context, entity);
        // Authored references keep the minimap marker registered across atlas pages.
        const origin = strip.minimapReferenceOrigin;
        const reference = origin ? {
          x: (strip.frameWidth * strip.anchorX - origin[0]) * strip.worldScale,
          y: (strip.frameHeight * strip.anchorY - origin[1]) * strip.worldScale,
        } : frameStripSpriteOffset(strip, strip.idleFrame || 0);
        const width = strip.iconVisibleBounds?.w || strip.frameWidth;
        const height = strip.iconVisibleBounds?.h || strip.frameHeight;
        const scale = 1 / ((strip.minimapVisibleSize || Math.max(width, height)) * ICON_PADDING_SCALE);
        const worldScale = frameStripWorldScale(strip, entity, context, frame);
        const adjusted = !!strip.firingWorldScale;
        const bodyScale = adjusted ? worldScale / strip.worldScale : 1;
        if (adjusted) {
          // Idle and firing cells may use different facing axes. Subtract the idle
          // origin in the active pose's axes so scaling preserves world anchors.
          const angle = frameStripVisualFacing(strip, entity, context, strip.idleFrame || 0) - rotation;
          const x = reference.x, y = reference.y;
          reference.x = x * Math.cos(angle) - y * Math.sin(angle);
          reference.y = x * Math.sin(angle) + y * Math.cos(angle);
        }
        // War Adept idle and ready images use the full cell plus padding.
        // Translate their pivots at the same pixel scale as the drawn image.
        const offsetScale = strip.warAdeptCardinal ? scale / ICON_PADDING_SCALE : scale;
        const kick = (offset.x - reference.x) / (adjusted || strip.warAdeptCardinal || strip.warAdeptThrust ? strip.worldScale : 1) * offsetScale;
        const step = (offset.y - reference.y) / (adjusted ? strip.worldScale : worldScale) * offsetScale;
        const frameScale = Math.max(strip.frameWidth, strip.frameHeight) * scale * bodyScale;
        const prefix = pageIndex != null ? `page:${pageIndex}:frame` : entity.daoMaster ? "master:frame" : entity.kind === KIND.PANZERFAUST && entity.panzerfaustLoaded !== true
          ? "unloaded-frame" : "frame";
        result = [{ part: framePart(prefix, frame), rotation, x: Math.cos(rotation) * kick - Math.sin(rotation) * step,
          y: Math.sin(rotation) * kick + Math.cos(rotation) * step, scaleX: frameScale, scaleY: frameScale, alpha: 1 }];
      } else {
        let stage = stages.get(entity.kind);
        if (!stage) {
          stage = createRigAnimationStage(definitions.get(entity.kind), {
            includeParts: new Set(entries.map(sprite => sprite.animationPart)),
          });
          stages.set(entity.kind, stage);
        }
        const pose = sampleRigAnimationInto(stage, entity, context);
        result = [];
        const partNames = spriteParts.get(entity.kind);
        for (let index = 0; index < entries.length; index++) {
          const sprite = entries[index];
          const part = pose.parts[sprite.animationPart];
          if (!part?.visible || part.alpha <= 0) continue;
          const frame = sprite.frame;
          const transform = resolvePngSpriteTransform(part, frame, sprite, {}, context);
          const px = frame.pixelsPerUnitX || frame.pixelsPerUnit || 1;
          const py = frame.pixelsPerUnitY || frame.pixelsPerUnit || 1;
          const dx = (transform.pivotX - frame.originX) * transform.scaleX;
          const dy = (transform.pivotY - frame.originY) * transform.scaleY;
          const c = Math.cos(transform.rotation), s = Math.sin(transform.rotation);
          // Same padded 128-unit origin and 1.8 size compensation as articulated minimap icons.
          const scale = 1.8 / (128 * ICON_PADDING_SCALE);
          result.push({ part: partNames[index], rotation: transform.rotation,
            x: (transform.x - dx * c + dy * s) * scale,
            y: (transform.y - dx * s - dy * c) * scale,
            scaleX: transform.scaleX * px, scaleY: transform.scaleY * py,
            alpha: part.alpha });
        }
      }
      layers.set(entity.id, result);
      return result;
    },
    destroy() { motion.clear(); frameInstances.clear(); records.clear(); layers.clear(); stages.clear(); },
  };
}
