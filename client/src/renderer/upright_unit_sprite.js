import { outsideSheet } from "./map_tilt.js";
import { tiltScreen, projectTiltPoint, prepareTiltProjection } from "../camera_tilt.js";

// Prewarp only the body quad. It remains in its original world-Y-sorted layer,
// so fog, canopy occlusion, contact shadows, selection rings and teardown keep their owners.
export function uprightBodyCorners(view, anchor, offsets) {
  const projection = prepareTiltProjection(view);
  const foot = projectTiltPoint(projection, anchor);
  if (foot.depth <= 0) return null;
  return offsets.map((offset) => projectTiltPoint(projection, {
    x: foot.x + offset.x / foot.depth,
    y: foot.y + offset.y / foot.depth,
  }, true));
}

// In a plain billboard both corners of each edge share an offset. Reuse it
// in screen space without changing the arithmetic or the 8×8 mesh.
export function uprightRectCorners(view, x, y, left, right, top, bottom) {
  const projection = prepareTiltProjection(view);
  const foot = projectTiltPoint(projection, { x, y });
  if (foot.depth <= 0) return null;
  const x0 = foot.x + left / foot.depth, x1 = foot.x + right / foot.depth;
  const y0 = foot.y + top / foot.depth, y1 = foot.y + bottom / foot.depth;
  return [
    projectTiltPoint(projection, { x: x0, y: y0 }, true), projectTiltPoint(projection, { x: x1, y: y0 }, true),
    projectTiltPoint(projection, { x: x1, y: y1 }, true), projectTiltPoint(projection, { x: x0, y: y1 }, true),
  ];
}

// Return a world-plane point whose final projection matches an upright body offset.
// Used by muzzle effects and HP anchors as well as the body's quad.
export function uprightWorldPoint(renderer, anchor, point) {
  if (!renderer._mapTiltDegrees) return point;
  const w = renderer.app.renderer.screen.width, h = renderer.app.renderer.screen.height;
  const zoom = renderer.world.scale.x;
  const rawAnchor = { x: anchor.x * zoom + renderer.world.x - w / 2,
    y: anchor.y * zoom + renderer.world.y - h / 2 };
  if (point.modelDepth) {
    const projection = prepareTiltProjection({ viewW: w, viewH: h, mapTilt: renderer._mapTiltDegrees });
    const foot = projectTiltPoint(projection, rawAnchor);
    const delta = point.modelDepth * zoom / (3 * h);
    const depth = foot.depth - delta;
    if (depth > 0) {
      const raw = projectTiltPoint(projection, {
        x: foot.x + ((point.x - anchor.x) * zoom + (foot.x - w / 2) * delta) / depth,
        y: foot.y + ((point.y - anchor.y) * zoom + (foot.y - h / 2) * delta) / depth,
      }, true);
      return { x: anchor.x + (raw.x - rawAnchor.x) / zoom, y: anchor.y + (raw.y - rawAnchor.y) / zoom };
    }
  }
  const corner = uprightBodyCorners({ viewW: w, viewH: h, mapTilt: renderer._mapTiltDegrees },
    rawAnchor, [{ x: (point.x - anchor.x) * zoom, y: (point.y - anchor.y) * zoom }])?.[0];
  return corner ? { x: anchor.x + (corner.x - rawAnchor.x) / zoom,
    y: anchor.y + (corner.y - rawAnchor.y) / zoom } : point;
}

export function updateUprightUnitSprite(renderer, instance, transformY, crop) {
  const tilt = renderer._mapTiltDegrees;
  const enabled = tilt && instance.strip.uprightBillboard && !instance.silhouetteShadow;
  if (!enabled) {
    if (instance.uprightMesh) instance.uprightMesh.visible = false;
    if (instance.uprightGlowMesh) instance.uprightGlowMesh.visible = false;
    return false;
  }
  const { sprite, container } = instance;
  const w = renderer.app.renderer.screen.width;
  const h = renderer.app.renderer.screen.height;
  const zoom = renderer.world.scale.x;
  const scale = container.scale.x;
  const x = container.x * zoom + renderer.world.x - w / 2;
  const y = container.y * zoom + renderer.world.y - h / 2;
  const width = instance.strip.frameWidth;
  const height = instance.strip.frameHeight;
  const left = (0 - sprite.anchor.x) * width * sprite.scale.x + sprite.x;
  const right = (1 - sprite.anchor.x) * width * sprite.scale.x + sprite.x;
  const top = (0 - sprite.anchor.y) * height * sprite.scale.y + sprite.y;
  const bottom = (1 - sprite.anchor.y) * height * sprite.scale.y + sprite.y;
  // The pose texture can change without changing its projected 8×8 grid.
  // A custom rocking transform may vary even when its function is unchanged.
  const last = instance.uprightProjection;
  const reuse = !transformY && last && !last.rocking && last.mesh === instance.uprightMesh &&
    last.w === w && last.h === h && last.tilt === tilt &&
    last.x === x && last.y === y && last.zoom === zoom && last.scale === scale &&
    last.left === left && last.right === right && last.top === top && last.bottom === bottom;
  let corners;
  if (!reuse) {
    const view = { viewW: w, viewH: h, mapTilt: tilt };
    // Rocking can move each corner independently.
    if (transformY) {
      const offset = (x, y) => ({ x: x * scale * zoom, y: transformY(x, y) * scale * zoom });
      corners = uprightBodyCorners(view, { x, y }, [
        offset(left, top), offset(right, top), offset(right, bottom), offset(left, bottom),
      ]);
    } else {
      corners = uprightRectCorners(view, x, y, left * scale * zoom, right * scale * zoom,
        top * scale * zoom, bottom * scale * zoom);
    }
    if (!corners) return false;
    // Only plain page bodies supply a crop. Their pose, picking and shadow
    // were already submitted. Hide both display paths until the quad returns.
    if (crop && (x < 0 || x > w || y < 0 || y > h) &&
        outsideSheet(renderer, corners, crop) && !sprite.filters?.length &&
        !container.filters?.length && !instance.itemGlow?.visible) {
      sprite.visible = false;
      if (instance.uprightMesh) instance.uprightMesh.visible = false;
      if (instance.uprightGlowMesh) instance.uprightGlowMesh.visible = false;
      return true;
    }
  }
  if (!instance.uprightMesh) {
    instance.uprightMesh = new PIXI.PerspectiveMesh({ texture: sprite.texture, verticesX: 8, verticesY: 8 });
    container.addChild(instance.uprightMesh);
  }
  const mesh = instance.uprightMesh;
  mesh.texture = sprite.texture;
  mesh.tint = sprite.tint;
  if (mesh.filters !== sprite.filters) mesh.filters = sprite.filters;
  mesh.visible = true;
  if (!reuse) {
    const d = zoom * scale;
    const points = last?.mesh === mesh ? last.points : new Array(8);
    for (let i = 0; i < 4; i++) {
      points[i * 2] = (corners[i].x - x) / d;
      points[i * 2 + 1] = (corners[i].y - y) / d;
    }
    mesh.setCorners(points[0], points[1], points[2], points[3], points[4], points[5], points[6], points[7]);
    instance.uprightProjection = { mesh, w, h, tilt, x, y, zoom, scale,
      left, right, top, bottom, points, rocking: !!transformY };
  }
  sprite.visible = false;
  // Cultivator item effects belong to the visible upright body, including its
  // foot anchor. Keep ground rays on the ground, but prewarp the body halo too.
  if (instance.itemGlow?.visible) {
    if (!instance.uprightGlowMesh) {
      instance.uprightGlowMesh = new PIXI.PerspectiveMesh({ texture: instance.itemGlow.texture, verticesX: 8, verticesY: 8 });
      container.addChildAt(instance.uprightGlowMesh, 0);
    }
    const glow = instance.uprightGlowMesh;
    glow.texture = instance.itemGlow.texture;
    glow.tint = instance.itemGlow.tint;
    glow.alpha = instance.itemGlow.alpha;
    glow.blendMode = instance.itemGlow.blendMode;
    glow.filters = instance.itemGlow.filters;
    glow.visible = true;
    glow.setCorners(...instance.uprightProjection.points);
    instance.itemGlow.visible = false;
  } else if (instance.uprightGlowMesh) instance.uprightGlowMesh.visible = false;
  return true;
}

// Match MapTiltPresentation's overscanned world coordinates for readability/occlusion queries.
export function projectRendererWorldPoint(renderer, point, inverse = false) {
  const zoom = renderer.world?.scale?.x || 1;
  const worldX = renderer.world?.x || 0, worldY = renderer.world?.y || 0;
  const w = renderer.app?.renderer?.screen?.width || 0;
  const h = renderer.app?.renderer?.screen?.height || 0;
  const tilted = !!renderer._mapTiltDegrees;
  const state = { viewW: w, viewH: h, mapTilt: renderer._mapTiltDegrees || 0 };
  if (inverse) {
    const raw = tiltScreen(state, point, true);
    return { x: (raw.x + (tilted ? w / 2 : 0) - worldX) / zoom,
      y: (raw.y + (tilted ? h / 2 : 0) - worldY) / zoom };
  }
  return tiltScreen(state, { x: point.x * zoom + worldX - (tilted ? w / 2 : 0),
    y: point.y * zoom + worldY - (tilted ? h / 2 : 0) });
}
