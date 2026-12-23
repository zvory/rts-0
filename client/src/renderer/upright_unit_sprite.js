import { tiltScreen } from "../camera_tilt.js";

// Prewarp only the body quad. It remains in its original world-Y-sorted layer,
// so fog, canopy occlusion, contact shadows, selection rings and teardown keep their owners.
export function uprightBodyCorners(view, anchor, offsets) {
  const foot = tiltScreen(view, anchor);
  if (foot.depth <= 0) return null;
  return offsets.map((offset) => tiltScreen(view, {
    x: foot.x + offset.x / foot.depth,
    y: foot.y + offset.y / foot.depth,
  }, true));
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
    const view = { viewW: w, viewH: h, mapTilt: renderer._mapTiltDegrees };
    const foot = tiltScreen(view, rawAnchor);
    const delta = point.modelDepth * zoom / (3 * h);
    const depth = foot.depth - delta;
    if (depth > 0) {
      const raw = tiltScreen(view, {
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

export function updateUprightUnitSprite(renderer, instance, transformY) {
  const enabled = renderer._mapTiltDegrees
    && instance.strip.uprightBillboard && !instance.silhouetteShadow;
  if (!enabled) {
    if (instance.uprightMesh) instance.uprightMesh.visible = false;
    if (instance.uprightGlowMesh) instance.uprightGlowMesh.visible = false;
    return;
  }
  const { sprite, container } = instance;
  const w = renderer.app.renderer.screen.width;
  const h = renderer.app.renderer.screen.height;
  const zoom = renderer.world.scale.x;
  const scale = container.scale.x;
  const view = { viewW: w, viewH: h, mapTilt: renderer._mapTiltDegrees };
  const anchor = {
    x: container.x * zoom + renderer.world.x - w / 2,
    y: container.y * zoom + renderer.world.y - h / 2,
  };
  const width = instance.strip.frameWidth;
  const height = instance.strip.frameHeight;
  const offsets = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => {
    const localX = (x - sprite.anchor.x) * width * sprite.scale.x + sprite.x;
    const localY = (y - sprite.anchor.y) * height * sprite.scale.y + sprite.y;
    return { x: localX * scale * zoom, y: (transformY ? transformY(localX, localY) : localY) * scale * zoom };
  });
  const corners = uprightBodyCorners(view, anchor, offsets);
  if (!corners) return;
  if (!instance.uprightMesh) {
    instance.uprightMesh = new PIXI.PerspectiveMesh({ texture: sprite.texture, verticesX: 8, verticesY: 8 });
    container.addChild(instance.uprightMesh);
  }
  const mesh = instance.uprightMesh;
  mesh.texture = sprite.texture;
  mesh.tint = sprite.tint;
  mesh.filters = sprite.filters;
  mesh.visible = true;
  mesh.setCorners(...meshCorners(corners, anchor, zoom, scale));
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
    glow.setCorners(...meshCorners(corners, anchor, zoom, scale));
    instance.itemGlow.visible = false;
  } else if (instance.uprightGlowMesh) instance.uprightGlowMesh.visible = false;
}

function meshCorners(corners, anchor, zoom, scale) {
  return corners.flatMap(p => [(p.x - anchor.x) / (zoom * scale), (p.y - anchor.y) / (zoom * scale)]);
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
