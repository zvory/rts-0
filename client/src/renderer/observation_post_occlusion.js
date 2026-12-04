import { UNIT_OCCLUSION_FRAME_BOUNDS } from "./rigs/unit_occlusion_frame_bounds.js";
import { KIND } from "../protocol.js";
import { projectRendererWorldPoint } from "./upright_unit_sprite.js";
import { OBSERVATION_POST_ALPHA_MASK } from "./rigs/observation_post_alpha_mask.js";

// Presentation-only alpha occupancy. No simulation footprints or fog admission are changed.
const MASK = OBSERVATION_POST_ALPHA_MASK;
const STRIDE = MASK.width + 1;
const AREA = new Uint32Array(STRIDE * (MASK.height + 1));
const MASK_BOUNDS = { x: MASK.width * MASK.cellSize, y: MASK.height * MASK.cellSize, width: 0, height: 0 };
let maskRight = 0, maskBottom = 0;
for (let y = 0; y < MASK.height; y++) {
  let sum = 0;
  const runs = MASK.rows[y] || [];
  if (runs.length) {
    MASK_BOUNDS.x = Math.min(MASK_BOUNDS.x, runs[0] * MASK.cellSize);
    MASK_BOUNDS.y = Math.min(MASK_BOUNDS.y, y * MASK.cellSize);
    maskRight = Math.max(maskRight, runs[runs.length - 1] * MASK.cellSize);
    maskBottom = (y + 1) * MASK.cellSize;
  }
  let run = 0;
  for (let x = 0; x < MASK.width; x++) {
    while (run < runs.length && x >= runs[run + 1]) run += 2;
    if (run < runs.length && x >= runs[run]) sum++;
    AREA[(y + 1) * STRIDE + x + 1] = AREA[y * STRIDE + x + 1] + sum;
  }
}

MASK_BOUNDS.width = maskRight - MASK_BOUNDS.x;
MASK_BOUNDS.height = maskBottom - MASK_BOUNDS.y;

export function observationPostAlphaOverlaps(rect) {
  if (!rect || ![rect.left, rect.top, rect.right, rect.bottom].every(Number.isFinite)
    || rect.right <= rect.left || rect.bottom <= rect.top) return false;
  const x0 = Math.max(0, Math.min(MASK.width, Math.floor(rect.left / MASK.cellSize)));
  const y0 = Math.max(0, Math.min(MASK.height, Math.floor(rect.top / MASK.cellSize)));
  const x1 = Math.max(0, Math.min(MASK.width, Math.ceil(rect.right / MASK.cellSize)));
  const y1 = Math.max(0, Math.min(MASK.height, Math.ceil(rect.bottom / MASK.cellSize)));
  return x1 > x0 && y1 > y0
    && AREA[y1 * STRIDE + x1] - AREA[y0 * STRIDE + x1]
      - AREA[y1 * STRIDE + x0] + AREA[y0 * STRIDE + x0] > 0;
}

export function observationPostOccluders(renderer, entities) {
  const occluders = [];
  for (const entity of entities || []) {
    if (entity?.kind !== KIND.OBSERVATION_POST || entity.visionOnly) continue;
    const instance = renderer._liveRigPools?.buildingRigs?.get?.(entity.id);
    const record = instance?.parts?.get?.("sprite.base");
    if (!record || !instance.atlas || instance.container?.visible === false || instance.container?.alpha === 0
      || instance.container?.parent !== renderer.layers?.units) continue;
    const upright = renderer._experimentalGraphicsEnabled && renderer._mapTiltDegrees;
    const bounds = rectangle(sourceCorners(MASK_BOUNDS).map(point => projectSpritePoint(renderer,
      instance.container, record.display, record.sprite.frame, point, upright)));
    occluders.push({ entity, instance, record, bounds });
  }
  return occluders;
}

/** Only an already-admitted unit behind a ready, presented tower may get this readability cue. */
export function observationPostsOccludeUnit(renderer, entity, occluders) {
  if (entity?.visionOnly || !occluders?.length) return false;
  const instance = renderer._liveRigPools?.liveUnitRigs?.get?.(entity.id);
  if (!instance || instance.container?.visible === false || instance.container?.alpha === 0) return false;
  const corners = presentedUnitCorners(renderer, instance);
  if (!corners) return false;
  const bounds = rectangle(corners);
  for (const post of occluders) {
    if (!(Number(entity.y) < Number(post.entity.y))) continue;
    if (bounds.right <= post.bounds.left || bounds.left >= post.bounds.right
      || bounds.bottom <= post.bounds.top || bounds.top >= post.bounds.bottom) continue;
    const projected = [
      [bounds.left, bounds.top], [bounds.right, bounds.top],
      [bounds.left, bounds.bottom], [bounds.right, bounds.bottom],
    ].map(([x, y]) => postSourcePoint(renderer, post, { x, y }));
    if (observationPostAlphaOverlaps(rectangle(projected))) return true;
  }
  return false;
}

// Current frame alpha bounds exclude transparent atlas padding, shadows and effect overlays.
export function presentedUnitCorners(renderer, instance) {
  const strip = instance.strip;
  if (strip) {
    const bounds = strip.poseGeometry?.frameBounds?.[instance._frameIndex]
      || UNIT_OCCLUSION_FRAME_BOUNDS[strip.image?.split("?")[0]]?.bounds?.[instance._frameIndex];
    if (!bounds || !instance.sprite) return null;
    const frame = { w: strip.frameWidth, h: strip.frameHeight };
    const upright = !!(renderer._mapTiltDegrees && strip.uprightBillboard);
    return sourceCorners(bounds).map(point => projectSpritePoint(renderer, instance.container,
      instance.sprite, frame, point, upright));
  }
  // Authored SVG/PNG rig selection geometry is body-only, unlike full-container bounds.
  const bounds = instance.definition?.bounds?.selection;
  if (!bounds) return null;
  return sourceCorners(bounds).map(point => projectWorld(renderer,
    containerPoint(instance.container, point)));
}

function sourceCorners(bounds) {
  return [{ x: bounds.x, y: bounds.y }, { x: bounds.x + bounds.width, y: bounds.y },
    { x: bounds.x, y: bounds.y + bounds.height },
    { x: bounds.x + bounds.width, y: bounds.y + bounds.height }];
}

function projectSpritePoint(renderer, container, sprite, frame, point, upright) {
  const local = rotate({
    x: (point.x - (sprite.anchor?.x || 0) * frame.w - (sprite.pivot?.x || 0)) * sprite.scale.x,
    y: (point.y - (sprite.anchor?.y || 0) * frame.h - (sprite.pivot?.y || 0)) * sprite.scale.y,
  }, sprite.rotation || 0);
  const world = containerPoint(container, { x: local.x + sprite.x, y: local.y + sprite.y });
  if (!upright) return projectWorld(renderer, world);
  const anchor = projectWorld(renderer, container);
  const zoom = renderer.world?.scale?.x || 1;
  return { x: anchor.x + (world.x - container.x) * zoom,
    y: anchor.y + (world.y - container.y) * zoom };
}

function postSourcePoint(renderer, post, point) {
  const { container } = post.instance;
  const { display: sprite, sprite: part } = post.record;
  const upright = renderer._experimentalGraphicsEnabled && renderer._mapTiltDegrees;
  let world;
  if (upright) {
    const anchor = projectWorld(renderer, container);
    const zoom = renderer.world?.scale?.x || 1;
    world = { x: container.x + (point.x - anchor.x) / zoom,
      y: container.y + (point.y - anchor.y) / zoom };
  } else world = unprojectWorld(renderer, point);
  const local = rotate({ x: world.x - container.x, y: world.y - container.y }, -(container.rotation || 0));
  const spriteLocal = rotate({ x: local.x / container.scale.x - sprite.x,
    y: local.y / container.scale.y - sprite.y }, -(sprite.rotation || 0));
  return { x: spriteLocal.x / sprite.scale.x + (sprite.anchor?.x || 0) * part.frame.w + (sprite.pivot?.x || 0),
    y: spriteLocal.y / sprite.scale.y + (sprite.anchor?.y || 0) * part.frame.h + (sprite.pivot?.y || 0) };
}

function containerPoint(container, point) {
  const local = rotate({ x: point.x * container.scale.x, y: point.y * container.scale.y }, container.rotation || 0);
  return { x: container.x + local.x, y: container.y + local.y };
}

function projectWorld(renderer, point) {
  return projectRendererWorldPoint(renderer, point);
}

function unprojectWorld(renderer, point) {
  return projectRendererWorldPoint(renderer, point, true);
}

function rotate(point, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return { x: point.x * c - point.y * s, y: point.x * s + point.y * c };
}

function rectangle(points) {
  return { left: Math.min(...points.map(p => p.x)), top: Math.min(...points.map(p => p.y)),
    right: Math.max(...points.map(p => p.x)), bottom: Math.max(...points.map(p => p.y)) };
}
